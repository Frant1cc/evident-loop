import { Router, type Response } from 'express';

import { failure, success } from '../response.js';
import {
  SkillConflictError,
  SkillMarkdownParseError,
  SkillNotFoundError,
  SkillReadonlyError,
  SkillValidationError,
  type SkillManager
} from '../skills/index.js';

/** HTTP adapter for managing official and user-defined research skills. */
export function createSkillsRouter(manager: SkillManager) {
  const router = Router();

  router.get('/', (_req, res) => {
    res.json(success({ skills: manager.list() }));
  });

  router.post('/import', (req, res) => {
    try {
      const markdown = typeof req.body?.markdown === 'string' ? req.body.markdown : '';
      const skill = manager.importMarkdown(markdown);
      res.status(201).json(success({ skill }));
    } catch (error) {
      respondSkillError(res, error);
    }
  });

  router.get('/:id', (req, res) => {
    const skill = manager.get(req.params.id);
    if (!skill) {
      res.status(404).json(failure('Skill not found'));
      return;
    }
    res.json(success({ skill }));
  });

  router.get('/:id/export', (req, res) => {
    try {
      const exported = manager.exportMarkdown(req.params.id);
      res.json(success(exported));
    } catch (error) {
      respondSkillError(res, error);
    }
  });

  router.post('/', (req, res) => {
    try {
      const body = req.body ?? {};
      const skill = manager.create({
        id: typeof body.id === 'string' ? body.id : undefined,
        label: String(body.label ?? ''),
        description: String(body.description ?? ''),
        instructions: String(body.instructions ?? ''),
        recommendedTools: Array.isArray(body.recommendedTools) ? body.recommendedTools : [],
        requiredTools: Array.isArray(body.requiredTools) ? body.requiredTools : [],
        enabled: typeof body.enabled === 'boolean' ? body.enabled : true
      });
      res.status(201).json(success({ skill }));
    } catch (error) {
      respondSkillError(res, error);
    }
  });

  router.put('/:id', (req, res) => {
    try {
      const body = req.body ?? {};
      const skill = manager.update(req.params.id, {
        label: String(body.label ?? ''),
        description: String(body.description ?? ''),
        instructions: String(body.instructions ?? ''),
        recommendedTools: Array.isArray(body.recommendedTools) ? body.recommendedTools : [],
        requiredTools: Array.isArray(body.requiredTools) ? body.requiredTools : [],
        enabled: typeof body.enabled === 'boolean' ? body.enabled : undefined
      });
      res.json(success({ skill }));
    } catch (error) {
      respondSkillError(res, error);
    }
  });

  router.patch('/:id/enabled', (req, res) => {
    if (typeof req.body?.enabled !== 'boolean') {
      res.status(400).json(failure('enabled must be a boolean'));
      return;
    }
    try {
      const skill = manager.setEnabled(req.params.id, req.body.enabled);
      res.json(success({ skill }));
    } catch (error) {
      respondSkillError(res, error);
    }
  });

  router.post('/:id/fork', (req, res) => {
    try {
      const body = req.body ?? {};
      const skill = manager.fork(req.params.id, {
        id: typeof body.id === 'string' ? body.id : undefined,
        label: typeof body.label === 'string' ? body.label : undefined
      });
      res.status(201).json(success({ skill }));
    } catch (error) {
      respondSkillError(res, error);
    }
  });

  router.delete('/:id', (req, res) => {
    try {
      const deleted = manager.archive(req.params.id);
      if (!deleted) {
        res.status(404).json(failure('Skill not found'));
        return;
      }
      res.json(success({ deleted: true }));
    } catch (error) {
      respondSkillError(res, error);
    }
  });

  return router;
}

function respondSkillError(res: Response, error: unknown) {
  const message = error instanceof Error ? error.message : '技能操作失败';
  if (error instanceof SkillValidationError || error instanceof SkillMarkdownParseError) {
    res.status(400).json(failure(message));
    return;
  }
  if (error instanceof SkillNotFoundError) {
    res.status(404).json(failure(message));
    return;
  }
  if (error instanceof SkillConflictError) {
    res.status(409).json(failure(message));
    return;
  }
  if (error instanceof SkillReadonlyError) {
    res.status(403).json(failure(message));
    return;
  }
  res.status(500).json(failure(message));
}
