import type { CreateUserSkillInput, ManagedResearchSkill } from './contracts.js';

export class SkillMarkdownParseError extends Error {}

/**
 * Parse a SKILL.md document (YAML frontmatter + Markdown instructions body).
 * Supports both EvidentLoop fields (`id`, `label`, `description`, `recommendedTools`, `requiredTools`)
 * and common Agent SKILL.md fields (`name`, `description`, `recommended_tools`, `required_tools`).
 */
export function parseSkillMarkdown(raw: string): CreateUserSkillInput {
  const normalized = raw.replace(/\r\n/g, '\n').trim();
  if (!normalized) {
    throw new SkillMarkdownParseError('SKILL.md 内容不能为空');
  }

  const frontmatterMatch = /^---\n([\s\S]*?)\n---(?:\n([\s\S]*))?$/.exec(normalized);
  if (!frontmatterMatch) {
    throw new SkillMarkdownParseError('SKILL.md 缺少 YAML Frontmatter（需以 --- 包裹元信息）');
  }

  const frontmatterText = frontmatterMatch[1] ?? '';
  const instructions = (frontmatterMatch[2] ?? '').trim();
  const fields = parseSimpleFrontmatter(frontmatterText);

  const id = firstString(fields.id);
  const name = firstString(fields.name);
  const label = firstString(fields.label) || name || id || '';
  const description = firstString(fields.description) || '';
  const recommendedTools = parseStringList(fields.recommendedTools ?? fields.recommended_tools);
  const requiredTools = parseStringList(fields.requiredTools ?? fields.required_tools);

  // Ensure required tools are included in recommended tools so imported files with only requiredTools work smoothly.
  const mergedRecommended = [...new Set([...recommendedTools, ...requiredTools])];

  return {
    ...(id ? { id } : name && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(name) ? { id: name } : {}),
    label,
    description,
    instructions,
    recommendedTools: mergedRecommended,
    requiredTools: [...new Set(requiredTools)]
  };
}

/** Format any skill as a portable SKILL.md file. */
export function formatSkillMarkdown(skill: Pick<
  ManagedResearchSkill,
  'id' | 'version' | 'label' | 'description' | 'instructions' | 'recommendedTools' | 'requiredTools'
>): string {
  const lines = [
    '---',
    `id: ${yamlScalar(skill.id)}`,
    `version: ${yamlScalar(skill.version)}`,
    `label: ${yamlScalar(skill.label)}`,
    `description: ${yamlScalar(skill.description)}`,
    ...formatYamlList('recommendedTools', skill.recommendedTools),
    ...formatYamlList('requiredTools', skill.requiredTools),
    '---',
    '',
    skill.instructions.trim(),
    ''
  ];
  return lines.join('\n');
}

function parseSimpleFrontmatter(source: string): Record<string, string | string[]> {
  const result: Record<string, string | string[]> = {};
  const lines = source.split('\n');
  let activeListKey: string | null = null;

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;

    const listItemMatch = /^\s*-\s+(.*)$/.exec(rawLine);
    if (listItemMatch && activeListKey) {
      const value = unquoteYaml(listItemMatch[1].trim());
      if (value) {
        const list = Array.isArray(result[activeListKey]) ? result[activeListKey] as string[] : [];
        list.push(value);
        result[activeListKey] = list;
      }
      continue;
    }

    const kvMatch = /^([A-Za-z0-9_-]+)\s*:\s*(.*)$/.exec(trimmed);
    if (!kvMatch) {
      activeListKey = null;
      continue;
    }

    const key = kvMatch[1];
    const rawValue = kvMatch[2].trim();
    if (!rawValue) {
      activeListKey = key;
      result[key] = [];
      continue;
    }

    activeListKey = null;
    if (rawValue.startsWith('[') && rawValue.endsWith(']')) {
      const inner = rawValue.slice(1, -1).trim();
      result[key] = inner
        ? inner.split(',').map((item) => unquoteYaml(item.trim())).filter(Boolean)
        : [];
    } else {
      result[key] = unquoteYaml(rawValue);
    }
  }

  return result;
}

function firstString(value: string | string[] | undefined): string {
  return typeof value === 'string' ? value.trim() : '';
}

function parseStringList(value: string | string[] | undefined): string[] {
  if (!value) return [];
  if (Array.isArray(value)) return value.map((item) => item.trim()).filter(Boolean);
  return value.split(',').map((item) => item.trim()).filter(Boolean);
}

function unquoteYaml(value: string): string {
  if (
    (value.startsWith('"') && value.endsWith('"')) ||
    (value.startsWith('\'') && value.endsWith('\''))
  ) {
    return value.slice(1, -1).replace(/\\"/g, '"').replace(/\\n/g, '\n');
  }
  return value;
}

function yamlScalar(value: string): string {
  const safe = value.replace(/\r?\n/g, ' ').trim();
  if (!safe || /[:#[\]{},&*?|>!%@`"'\\]/.test(safe)) {
    return JSON.stringify(safe);
  }
  return safe;
}

function formatYamlList(key: string, items: string[]): string[] {
  if (!items.length) return [`${key}: []`];
  return [
    `${key}:`,
    ...items.map((item) => `  - ${yamlScalar(item)}`)
  ];
}
