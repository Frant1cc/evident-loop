import assert from 'node:assert/strict';
import test from 'node:test';

import {
  createUserSkill,
  deleteUserSkill,
  exportSkillMarkdown,
  forkSkill,
  importSkillMarkdown,
  listManagedSkills,
  setUserSkillEnabled,
  updateUserSkill
} from './skills';

test('skills API client sends expected endpoints and parses responses', async () => {
  const calls: Array<{ url: string; method: string; body?: string }> = [];
  const originalFetch = globalThis.fetch;

  globalThis.fetch = (async (input: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]) => {
    const url = String(input);
    const method = init?.method ?? 'GET';
    calls.push({ url, method, body: typeof init?.body === 'string' ? init.body : undefined });

    if (url === '/api/skills' && method === 'GET') {
      return jsonResponse({ code: 1, message: 'ok', data: { skills: [] } });
    }
    if (url.endsWith('/export')) {
      return jsonResponse({ code: 1, message: 'ok', data: { filename: 'a.SKILL.md', content: '---\nid: a\n---' } });
    }
    if (method === 'DELETE') {
      return jsonResponse({ code: 1, message: 'ok', data: { deleted: true } });
    }
    return jsonResponse({
      code: 1,
      message: 'ok',
      data: {
        skill: {
          id: 'custom-a',
          version: '1.0.0',
          source: 'user',
          readonly: false,
          enabled: true,
          label: 'Custom A',
          description: 'desc',
          instructions: 'do work',
          recommendedTools: [],
          requiredTools: [],
          versionCount: 1
        }
      }
    });
  }) as typeof fetch;

  try {
    const list = await listManagedSkills();
    assert.deepEqual(list.skills, []);

    const created = await createUserSkill({
      label: 'Custom A',
      description: 'desc',
      instructions: 'do work',
      recommendedTools: [],
      requiredTools: []
    });
    assert.equal(created.skill.id, 'custom-a');

    await updateUserSkill('custom-a', {
      label: 'Custom A2',
      description: 'desc',
      instructions: 'do work',
      recommendedTools: [],
      requiredTools: []
    });
    await setUserSkillEnabled('custom-a', false);
    await forkSkill('technology-comparison');
    await importSkillMarkdown('---\nid: a\n---\nbody');
    const exported = await exportSkillMarkdown('custom-a');
    assert.equal(exported.filename, 'a.SKILL.md');
    const deleted = await deleteUserSkill('custom-a');
    assert.equal(deleted.deleted, true);

    assert.deepEqual(
      calls.map((c) => `${c.method} ${c.url}`),
      [
        'GET /api/skills',
        'POST /api/skills',
        'PUT /api/skills/custom-a',
        'PATCH /api/skills/custom-a/enabled',
        'POST /api/skills/technology-comparison/fork',
        'POST /api/skills/import',
        'GET /api/skills/custom-a/export',
        'DELETE /api/skills/custom-a'
      ]
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});

function jsonResponse(payload: unknown) {
  return new Response(JSON.stringify(payload), {
    status: 200,
    headers: { 'Content-Type': 'application/json' }
  });
}
