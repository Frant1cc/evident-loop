export type ResearchSkillSource = 'official' | 'user';

export type ManagedResearchSkill = {
  id: string;
  version: string;
  source: ResearchSkillSource;
  readonly: boolean;
  enabled: boolean;
  label: string;
  description: string;
  instructions: string;
  recommendedTools: string[];
  requiredTools: string[];
  versionCount: number;
  createdAt?: string;
  updatedAt?: string;
};

export type CreateUserSkillPayload = {
  id?: string;
  label: string;
  description: string;
  instructions: string;
  recommendedTools: string[];
  requiredTools: string[];
  enabled?: boolean;
};

export type UpdateUserSkillPayload = {
  label: string;
  description: string;
  instructions: string;
  recommendedTools: string[];
  requiredTools: string[];
  enabled?: boolean;
};

type ApiResponse<T> = {
  code: 0 | 1;
  message: string;
  data: T | null;
};

export function listManagedSkills() {
  return request<{ skills: ManagedResearchSkill[] }>('/api/skills');
}

export function createUserSkill(payload: CreateUserSkillPayload) {
  return request<{ skill: ManagedResearchSkill }>('/api/skills', {
    method: 'POST',
    body: payload
  });
}

export function updateUserSkill(id: string, payload: UpdateUserSkillPayload) {
  return request<{ skill: ManagedResearchSkill }>(`/api/skills/${encodeURIComponent(id)}`, {
    method: 'PUT',
    body: payload
  });
}

export function setUserSkillEnabled(id: string, enabled: boolean) {
  return request<{ skill: ManagedResearchSkill }>(`/api/skills/${encodeURIComponent(id)}/enabled`, {
    method: 'PATCH',
    body: { enabled }
  });
}

export function forkSkill(sourceId: string, overrides?: { id?: string; label?: string }) {
  return request<{ skill: ManagedResearchSkill }>(`/api/skills/${encodeURIComponent(sourceId)}/fork`, {
    method: 'POST',
    body: overrides ?? {}
  });
}

export function deleteUserSkill(id: string) {
  return request<{ deleted: boolean }>(`/api/skills/${encodeURIComponent(id)}`, {
    method: 'DELETE'
  });
}

export function importSkillMarkdown(markdown: string) {
  return request<{ skill: ManagedResearchSkill }>('/api/skills/import', {
    method: 'POST',
    body: { markdown }
  });
}

export function exportSkillMarkdown(id: string) {
  return request<{ filename: string; content: string }>(`/api/skills/${encodeURIComponent(id)}/export`);
}

async function request<T>(path: string, options: { method?: string; body?: unknown } = {}): Promise<T> {
  const response = await fetch(path, {
    method: options.method ?? 'GET',
    headers: options.body !== undefined ? { 'Content-Type': 'application/json' } : undefined,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined
  });
  const payload = (await response.json().catch(() => null)) as ApiResponse<T> | null;
  if (!response.ok || !payload || payload.code !== 1 || payload.data === null) {
    throw new Error(payload?.message || `请求失败（${response.status}）`);
  }
  return payload.data;
}
