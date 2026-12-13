import { randomBytes } from 'node:crypto';

import type {
  CreateUserSkillInput,
  ManagedResearchSkill,
  OfficialResearchSkill,
  UpdateUserSkillInput
} from './contracts.js';
import { formatSkillMarkdown, parseSkillMarkdown } from './markdown.js';
import {
  ID_PATTERN,
  MAX_INSTRUCTIONS_LENGTH,
  type ResearchSkillRegistry,
  validateSkillDefinition
} from './registry.js';
import type { StoredUserSkill, UserSkillStore } from './store.js';

export class SkillValidationError extends Error {}
export class SkillNotFoundError extends Error {}
export class SkillConflictError extends Error {}
export class SkillReadonlyError extends Error {}

export type SkillManager = {
  list: () => ManagedResearchSkill[];
  get: (id: string) => ManagedResearchSkill | undefined;
  create: (input: CreateUserSkillInput) => ManagedResearchSkill;
  update: (id: string, input: UpdateUserSkillInput) => ManagedResearchSkill;
  setEnabled: (id: string, enabled: boolean) => ManagedResearchSkill;
  fork: (sourceId: string, overrides?: { id?: string; label?: string }) => ManagedResearchSkill;
  archive: (id: string) => boolean;
  importMarkdown: (markdown: string) => ManagedResearchSkill;
  exportMarkdown: (id: string) => { filename: string; content: string };
};

export type CreateSkillManagerOptions = {
  officialRegistry: ResearchSkillRegistry;
  userStore: UserSkillStore;
  /** Built-in model-visible tool names that user skills are allowed to bind. */
  allowedToolNames: Set<string>;
};

export function createSkillManager(options: CreateSkillManagerOptions): SkillManager {
  const { officialRegistry, userStore, allowedToolNames } = options;

  const isOfficialId = (id: string) => Boolean(officialRegistry.getLatest(id));

  const officialToManaged = (definition: OfficialResearchSkill): ManagedResearchSkill => ({
    id: definition.id,
    version: definition.version,
    source: 'official',
    readonly: true,
    enabled: true,
    label: definition.label,
    description: definition.description,
    instructions: definition.instructions,
    recommendedTools: [...definition.tools.recommended],
    requiredTools: [...definition.tools.required],
    versionCount: 1
  });

  const storedToManaged = (stored: StoredUserSkill): ManagedResearchSkill => ({
    id: stored.definition.id,
    version: stored.definition.version,
    source: 'user',
    readonly: false,
    enabled: stored.enabled,
    label: stored.definition.label,
    description: stored.definition.description,
    instructions: stored.definition.instructions,
    recommendedTools: [...stored.definition.tools.recommended],
    requiredTools: [...stored.definition.tools.required],
    versionCount: stored.versionCount,
    createdAt: stored.createdAt,
    updatedAt: stored.updatedAt
  });

  const get = (id: string): ManagedResearchSkill | undefined => {
    const official = officialRegistry.getLatest(id);
    if (official) return officialToManaged(official);
    const stored = userStore.getActive(id);
    return stored ? storedToManaged(stored) : undefined;
  };

  const allocateSkillId = (preferredId: string | undefined, label: string): string => {
    const trimmed = preferredId?.trim().toLowerCase();
    if (trimmed) {
      if (!ID_PATTERN.test(trimmed)) {
        throw new SkillValidationError('技能 ID 只能包含小写字母、数字和连字符（例如 competitor-analysis）');
      }
      if (isOfficialId(trimmed)) {
        throw new SkillConflictError(`技能 ID“${trimmed}”为内置官方技能保留，请使用其他 ID`);
      }
      if (userStore.getActive(trimmed)) {
        throw new SkillConflictError(`技能 ID“${trimmed}”已存在`);
      }
      return trimmed;
    }

    const base = slugifyLabel(label) || `custom-skill-${randomBytes(3).toString('hex')}`;
    if (!isOfficialId(base) && !userStore.getActive(base)) return base;
    for (let i = 2; i <= 99; i++) {
      const candidate = `${base}-${i}`;
      if (!isOfficialId(candidate) && !userStore.getActive(candidate)) return candidate;
    }
    return `${base}-${randomBytes(3).toString('hex')}`;
  };

  const normalizeAndValidatePayload = (
    id: string,
    input: Omit<CreateUserSkillInput, 'id' | 'enabled'>
  ): Omit<OfficialResearchSkill, 'version' | 'source'> => {
    const label = String(input.label ?? '').trim();
    const description = String(input.description ?? '').trim();
    const instructions = String(input.instructions ?? '').trim();
    const required = uniqueStrings(input.requiredTools);
    // Keep recommended as a superset of required.
    const recommended = uniqueStrings([...(input.recommendedTools ?? []), ...required]);

    if (!label) throw new SkillValidationError('请填写技能名称');
    if (label.length > 60) throw new SkillValidationError('技能名称不能超过 60 个字符');
    if (!description) throw new SkillValidationError('请填写技能简介');
    if (description.length > 240) throw new SkillValidationError('技能简介不能超过 240 个字符');
    if (!instructions) throw new SkillValidationError('请填写技能指令（Instructions）');
    if (instructions.length > MAX_INSTRUCTIONS_LENGTH) {
      throw new SkillValidationError(`技能指令不能超过 ${MAX_INSTRUCTIONS_LENGTH} 个字符`);
    }

    const candidate: OfficialResearchSkill = {
      id,
      version: '1.0.0',
      source: 'user',
      label,
      description,
      instructions,
      tools: { recommended, required }
    };

    try {
      validateSkillDefinition(candidate, allowedToolNames);
    } catch (error) {
      throw new SkillValidationError(
        error instanceof Error ? formatValidationMessage(error.message) : '技能配置校验失败'
      );
    }

    return {
      id,
      label,
      description,
      instructions,
      tools: { recommended, required }
    };
  };

  const create = (input: CreateUserSkillInput): ManagedResearchSkill => {
    const id = allocateSkillId(input.id, input.label ?? '');
    const payload = normalizeAndValidatePayload(id, input);
    const created = userStore.create(payload, input.enabled ?? true);
    return storedToManaged(created);
  };

  return {
    list: () => {
      const officialList = officialRegistry.list().map(officialToManaged);
      const userList = userStore.listActive().map(storedToManaged);
      return [...officialList, ...userList];
    },

    get,

    create,

    update: (id, input) => {
      if (isOfficialId(id)) {
        throw new SkillReadonlyError('内置官方技能不可直接修改，请先复制为自定义技能');
      }
      if (!userStore.getActive(id)) {
        throw new SkillNotFoundError(`未找到自定义技能：${id}`);
      }
      const payload = normalizeAndValidatePayload(id, input);
      const updated = userStore.update(
        id,
        {
          label: payload.label,
          description: payload.description,
          instructions: payload.instructions,
          tools: payload.tools
        },
        input.enabled
      );
      if (!updated) throw new SkillNotFoundError(`未找到自定义技能：${id}`);
      return storedToManaged(updated);
    },

    setEnabled: (id, enabled) => {
      if (isOfficialId(id)) {
        throw new SkillReadonlyError('内置官方技能始终保持启用状态');
      }
      const updated = userStore.setEnabled(id, enabled);
      if (!updated) throw new SkillNotFoundError(`未找到自定义技能：${id}`);
      return storedToManaged(updated);
    },

    fork: (sourceId, overrides) => {
      const source = get(sourceId);
      if (!source) throw new SkillNotFoundError(`未找到源技能：${sourceId}`);
      const preferredId = overrides?.id?.trim() || undefined;
      const label = overrides?.label?.trim() || `${source.label}（副本）`;
      const baseSlug = preferredId || `${source.id}-custom`;
      const id = preferredId
        ? allocateSkillId(preferredId, label)
        : allocateSkillId(undefined, baseSlug);

      const payload = normalizeAndValidatePayload(id, {
        label,
        description: source.description,
        instructions: source.instructions,
        recommendedTools: source.recommendedTools,
        requiredTools: source.requiredTools
      });
      return storedToManaged(userStore.create(payload, true));
    },

    archive: (id) => {
      if (isOfficialId(id)) {
        throw new SkillReadonlyError('内置官方技能不可删除');
      }
      return userStore.archive(id);
    },

    importMarkdown: (markdown) => {
      const parsed = parseSkillMarkdown(markdown);
      // Drop unknown tools only if not specified? No — validate strictly so user sees clear feedback.
      return create(parsed);
    },

    exportMarkdown: (id) => {
      const skill = get(id);
      if (!skill) throw new SkillNotFoundError(`未找到技能：${id}`);
      return {
        filename: `${skill.id}.SKILL.md`,
        content: formatSkillMarkdown(skill)
      };
    }
  };
}

function uniqueStrings(items: unknown): string[] {
  if (!Array.isArray(items)) return [];
  return [...new Set(items.filter((item): item is string => typeof item === 'string').map((item) => item.trim()).filter(Boolean))];
}

function slugifyLabel(label: string): string {
  const ascii = label
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return ascii && ID_PATTERN.test(ascii) ? ascii : '';
}

function formatValidationMessage(message: string): string {
  const unknownMatch = /references unknown tool: (.+)$/.exec(message);
  if (unknownMatch) {
    return `引用了不支持的工具：${unknownMatch[1]}（自定义技能仅支持内置研究工具）`;
  }
  return message;
}
