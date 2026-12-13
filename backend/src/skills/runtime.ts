import type {
  OfficialResearchSkill,
  ResearchSkillInfo,
  ResearchSkillSnapshot,
  ResolvedResearchSkill
} from './contracts.js';
import { officialResearchSkills } from './catalog/index.js';
import {
  computeSkillDigest,
  createResearchSkillRegistry,
  snapshotMatches,
  skillKey,
  type CreateRegistryOptions,
  type ResearchSkillRegistry
} from './registry.js';
import type { UserSkillStore } from './store.js';

export type ResearchSkillRuntime = {
  list: () => ResearchSkillInfo[];
  resolveLatest: (id: string) => ResolvedResearchSkill;
  resolveSnapshot: (snapshot: ResearchSkillSnapshot) => ResolvedResearchSkill;
  createSnapshot: (id: string) => ResearchSkillSnapshot;
};

export function createResearchSkillRuntime(
  registry: ResearchSkillRegistry,
  userStore?: UserSkillStore
): ResearchSkillRuntime {
  const resolve = (definition: OfficialResearchSkill): ResolvedResearchSkill => ({
    definition: {
      ...definition,
      source: definition.source ?? 'official'
    },
    snapshot: {
      id: definition.id,
      version: definition.version,
      digest: computeSkillDigest(definition)
    }
  });

  const findLatest = (id: string): OfficialResearchSkill | undefined => {
    const official = registry.getLatest(id);
    if (official) return { ...official, source: 'official' };
    const stored = userStore?.getActive(id);
    if (!stored || !stored.enabled) return undefined;
    return stored.definition;
  };

  const findVersion = (id: string, version: string): OfficialResearchSkill | undefined => {
    const official = registry.getVersion(id, version);
    if (official) return { ...official, source: 'official' };
    return userStore?.getVersion(id, version);
  };

  return {
    list: () => {
      const officialInfos = registry.list().map((definition) => toInfo({ ...definition, source: 'official' }));
      const userInfos = (userStore?.listActive() ?? [])
        .filter((stored) => stored.enabled)
        .map((stored) => toInfo(stored.definition));
      return [...officialInfos, ...userInfos];
    },
    resolveLatest: (id) => resolve(mustGetLatest(findLatest, id)),
    resolveSnapshot: (snapshot) => {
      const definition = findVersion(snapshot.id, snapshot.version);
      if (!definition) throw new Error(`Research skill version not found: ${skillKey(snapshot.id, snapshot.version)}`);
      if (!snapshotMatches(definition, snapshot)) {
        throw new Error(`Research skill digest mismatch for ${skillKey(snapshot.id, snapshot.version)}`);
      }
      return resolve(definition);
    },
    createSnapshot: (id) => resolve(mustGetLatest(findLatest, id)).snapshot
  };
}

/** Default runtime bound to the shipped catalog, optional user store, and a fixed tool-name set. */
export function createDefaultResearchSkillRuntime(
  options: CreateRegistryOptions & { userStore?: UserSkillStore }
): ResearchSkillRuntime {
  return createResearchSkillRuntime(
    createResearchSkillRegistry(officialResearchSkills, options),
    options.userStore
  );
}

function mustGetLatest(
  findLatest: (id: string) => OfficialResearchSkill | undefined,
  id: string
): OfficialResearchSkill {
  const definition = findLatest(id);
  if (!definition) throw new Error(`Unknown research skill: ${id}`);
  return definition;
}

function toInfo(definition: OfficialResearchSkill): ResearchSkillInfo {
  return {
    id: definition.id,
    version: definition.version,
    source: definition.source ?? 'official',
    label: definition.label,
    description: definition.description,
    recommendedTools: [...definition.tools.recommended],
    requiredTools: [...definition.tools.required]
  };
}
