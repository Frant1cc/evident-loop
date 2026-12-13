import { sqlite } from '../db.js';
import type { OfficialResearchSkill } from './contracts.js';
import { computeSkillDigest } from './registry.js';

export type StoredUserSkill = {
  definition: OfficialResearchSkill;
  enabled: boolean;
  archivedAt: string | null;
  versionCount: number;
  createdAt: string;
  updatedAt: string;
};

export type UserSkillStore = {
  listActive: () => StoredUserSkill[];
  getActive: (id: string) => StoredUserSkill | undefined;
  getVersion: (id: string, version: string) => OfficialResearchSkill | undefined;
  create: (
    payload: Omit<OfficialResearchSkill, 'version' | 'source'>,
    enabled: boolean
  ) => StoredUserSkill;
  update: (
    id: string,
    payload: Omit<OfficialResearchSkill, 'id' | 'version' | 'source'>,
    enabled?: boolean
  ) => StoredUserSkill | undefined;
  setEnabled: (id: string, enabled: boolean) => StoredUserSkill | undefined;
  archive: (id: string) => boolean;
};

type UserSkillRow = {
  id: string;
  current_version: string;
  enabled: number;
  archived_at: string | null;
  created_at: string;
  updated_at: string;
  label: string;
  description: string;
  instructions: string;
  recommended_tools_json: string;
  required_tools_json: string;
  digest: string;
  version_count: number;
};

type UserSkillVersionRow = {
  skill_id: string;
  version: string;
  label: string;
  description: string;
  instructions: string;
  recommended_tools_json: string;
  required_tools_json: string;
  digest: string;
};

export function bumpSkillVersion(version: string): string {
  const match = /^(\d+)\.(\d+)\.(\d+)$/.exec(version.trim());
  if (!match) return `${version.trim()}.1`;
  const major = Number(match[1]);
  const minor = Number(match[2]) + 1;
  return `${major}.${minor}.0`;
}

function parseToolsJson(raw: string): string[] {
  try {
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === 'string') : [];
  } catch {
    return [];
  }
}

function rowToStoredSkill(row: UserSkillRow): StoredUserSkill {
  return {
    definition: {
      id: row.id,
      version: row.current_version,
      source: 'user',
      label: row.label,
      description: row.description,
      instructions: row.instructions,
      tools: {
        recommended: parseToolsJson(row.recommended_tools_json),
        required: parseToolsJson(row.required_tools_json)
      }
    },
    enabled: row.enabled === 1,
    archivedAt: row.archived_at,
    versionCount: row.version_count,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  };
}

function versionRowToDefinition(row: UserSkillVersionRow): OfficialResearchSkill {
  return {
    id: row.skill_id,
    version: row.version,
    source: 'user',
    label: row.label,
    description: row.description,
    instructions: row.instructions,
    tools: {
      recommended: parseToolsJson(row.recommended_tools_json),
      required: parseToolsJson(row.required_tools_json)
    }
  };
}

function sameContent(a: OfficialResearchSkill, b: Omit<OfficialResearchSkill, 'version' | 'source'>): boolean {
  const sortUnique = (items: string[]) => [...new Set(items)].sort();
  return (
    a.label === b.label &&
    a.description === b.description &&
    a.instructions === b.instructions &&
    JSON.stringify(sortUnique(a.tools.recommended)) === JSON.stringify(sortUnique(b.tools.recommended)) &&
    JSON.stringify(sortUnique(a.tools.required)) === JSON.stringify(sortUnique(b.tools.required))
  );
}

const SELECT_ACTIVE_BASE = `
  SELECT
    s.id,
    s.current_version,
    s.enabled,
    s.archived_at,
    s.created_at,
    s.updated_at,
    v.label,
    v.description,
    v.instructions,
    v.recommended_tools_json,
    v.required_tools_json,
    v.digest,
    (SELECT COUNT(*) FROM user_skill_versions vc WHERE vc.skill_id = s.id) AS version_count
  FROM user_skills s
  INNER JOIN user_skill_versions v
    ON v.skill_id = s.id AND v.version = s.current_version
`;

export function createSqliteUserSkillStore(): UserSkillStore {
  const getActive = (id: string): StoredUserSkill | undefined => {
    const row = sqlite
      .prepare(`${SELECT_ACTIVE_BASE} WHERE s.id = ? AND s.archived_at IS NULL`)
      .get(id) as UserSkillRow | undefined;
    return row ? rowToStoredSkill(row) : undefined;
  };

  return {
    listActive: () => {
      const rows = sqlite
        .prepare(`${SELECT_ACTIVE_BASE} WHERE s.archived_at IS NULL ORDER BY s.updated_at DESC, s.id ASC`)
        .all() as UserSkillRow[];
      return rows.map(rowToStoredSkill);
    },

    getActive,

    getVersion: (id: string, version: string) => {
      const row = sqlite
        .prepare(`
          SELECT skill_id, version, label, description, instructions,
                 recommended_tools_json, required_tools_json, digest
          FROM user_skill_versions
          WHERE skill_id = ? AND version = ?
        `)
        .get(id, version) as UserSkillVersionRow | undefined;
      return row ? versionRowToDefinition(row) : undefined;
    },

    create: (payload, enabled) => {
      const now = new Date().toISOString();
      const tx = sqlite.transaction(() => {
        const existing = sqlite
          .prepare('SELECT id, current_version, archived_at FROM user_skills WHERE id = ?')
          .get(payload.id) as { id: string; current_version: string; archived_at: string | null } | undefined;

        if (existing && !existing.archived_at) {
          throw new Error(`技能 ID 已存在：${payload.id}`);
        }

        const version = existing ? bumpSkillVersion(existing.current_version) : '1.0.0';
        const definition: OfficialResearchSkill = {
          ...payload,
          version,
          source: 'user'
        };
        const digest = computeSkillDigest(definition);

        if (existing) {
          sqlite
            .prepare(`
              UPDATE user_skills
              SET current_version = ?, enabled = ?, archived_at = NULL, updated_at = ?
              WHERE id = ?
            `)
            .run(version, enabled ? 1 : 0, now, payload.id);
        } else {
          sqlite
            .prepare(`
              INSERT INTO user_skills (id, current_version, enabled, archived_at, created_at, updated_at)
              VALUES (?, ?, ?, NULL, ?, ?)
            `)
            .run(payload.id, version, enabled ? 1 : 0, now, now);
        }

        sqlite
          .prepare(`
            INSERT INTO user_skill_versions (
              skill_id, version, label, description, instructions,
              recommended_tools_json, required_tools_json, digest, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
          `)
          .run(
            definition.id,
            definition.version,
            definition.label,
            definition.description,
            definition.instructions,
            JSON.stringify(definition.tools.recommended),
            JSON.stringify(definition.tools.required),
            digest,
            now
          );
      });
      tx();
      const created = getActive(payload.id);
      if (!created) throw new Error(`Failed to persist user skill: ${payload.id}`);
      return created;
    },

    update: (id, payload, enabled) => {
      const current = getActive(id);
      if (!current) return undefined;
      const now = new Date().toISOString();
      const nextEnabled = enabled ?? current.enabled;
      const contentChanged = !sameContent(current.definition, { id, ...payload });

      const tx = sqlite.transaction(() => {
        if (!contentChanged) {
          sqlite
            .prepare('UPDATE user_skills SET enabled = ?, updated_at = ? WHERE id = ? AND archived_at IS NULL')
            .run(nextEnabled ? 1 : 0, now, id);
          return;
        }

        const nextVersion = bumpSkillVersion(current.definition.version);
        const definition: OfficialResearchSkill = {
          id,
          version: nextVersion,
          source: 'user',
          ...payload
        };
        const digest = computeSkillDigest(definition);

        sqlite
          .prepare(`
            INSERT INTO user_skill_versions (
              skill_id, version, label, description, instructions,
              recommended_tools_json, required_tools_json, digest, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
          `)
          .run(
            definition.id,
            definition.version,
            definition.label,
            definition.description,
            definition.instructions,
            JSON.stringify(definition.tools.recommended),
            JSON.stringify(definition.tools.required),
            digest,
            now
          );

        sqlite
          .prepare(`
            UPDATE user_skills
            SET current_version = ?, enabled = ?, updated_at = ?
            WHERE id = ? AND archived_at IS NULL
          `)
          .run(nextVersion, nextEnabled ? 1 : 0, now, id);
      });
      tx();
      return getActive(id);
    },

    setEnabled: (id, enabled) => {
      const now = new Date().toISOString();
      const result = sqlite
        .prepare('UPDATE user_skills SET enabled = ?, updated_at = ? WHERE id = ? AND archived_at IS NULL')
        .run(enabled ? 1 : 0, now, id);
      if (!result.changes) return undefined;
      return getActive(id);
    },

    archive: (id) => {
      const now = new Date().toISOString();
      const result = sqlite
        .prepare('UPDATE user_skills SET archived_at = ?, enabled = 0, updated_at = ? WHERE id = ? AND archived_at IS NULL')
        .run(now, now, id);
      return result.changes > 0;
    }
  };
}
