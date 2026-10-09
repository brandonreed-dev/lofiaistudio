import { Router } from 'express';
import type { Response } from 'express';
import { v4 as uuidv4 } from 'uuid';
import type { ApiResponse, OrganizationMember } from '@lofiaistudio/shared';
import { organizationMemberRepository, organizationRepository } from '../../services/repositories/index.js';

/**
 * Organizations routes.
 *
 * Extracted from the legacy `registerApiRoutes` monolith (v0.2.0 routing
 * refactor). Mounted at `/organizations` and gated behind owner/admin auth by
 * `createApiRouter` when auth is enforced.
 */

function now(): string {
  return new Date().toISOString();
}

function respond<T>(res: Response, data: T, status = 200) {
  res.status(status).json({ success: true, data } satisfies ApiResponse<T>);
}

function fail(res: Response, message: string, status = 500) {
  res.status(status).json({ success: false, error: message } satisfies ApiResponse<null>);
}

export function createOrganizationsRouter(): Router {
  const router = Router();

  router.get('/', async (_req, res) => {
    try {
      const organizations = organizationRepository.list();
      respond(res, organizations);
    } catch (error) {
      fail(res, error instanceof Error ? error.message : String(error));
    }
  });

  router.get('/:id', async (req, res) => {
    try {
      const organization = organizationRepository.list()
        .find((o) => o.id === req.params.id);
      if (!organization) return fail(res, 'Organization not found', 404);
      respond(res, organization);
    } catch (error) {
      fail(res, error instanceof Error ? error.message : String(error));
    }
  });

  router.post('/', async (req, res) => {
    try {
      const organization = organizationRepository.add({
        id: uuidv4(),
        ...req.body,
        createdAt: now(),
        updatedAt: now(),
      });
      respond(res, organization, 201);
    } catch (error) {
      fail(res, error instanceof Error ? error.message : String(error));
    }
  });

  router.put('/:id', async (req, res) => {
    try {
      const updated = organizationRepository.update(req.params.id, {
        ...req.body,
        updatedAt: now(),
      });
      if (!updated) return fail(res, 'Organization not found', 404);
      respond(res, updated);
    } catch (error) {
      fail(res, error instanceof Error ? error.message : String(error));
    }
  });

  router.delete('/:id', async (req, res) => {
    try {
      const deleted = organizationRepository.remove(req.params.id);
      if (!deleted) return fail(res, 'Organization not found', 404);
      respond(res, { success: true });
    } catch (error) {
      fail(res, error instanceof Error ? error.message : String(error));
    }
  });

  router.get('/:orgId/members', async (req, res) => {
    try {
      const members = organizationMemberRepository.list()
        .filter((m) => m.orgId === req.params.orgId);
      respond(res, members);
    } catch (error) {
      fail(res, error instanceof Error ? error.message : String(error));
    }
  });

  router.post('/:orgId/members', async (req, res) => {
    try {
      const member = organizationMemberRepository.add({
        id: uuidv4(),
        orgId: req.params.orgId,
        ...req.body,
        joinedAt: now(),
      });
      respond(res, member, 201);
    } catch (error) {
      fail(res, error instanceof Error ? error.message : String(error));
    }
  });

  router.delete('/:orgId/members/:userId', async (req, res) => {
    try {
      const members = organizationMemberRepository.list();
      const remaining = members.filter(
        (m) => !(m.orgId === req.params.orgId && m.userId === req.params.userId)
      );
      if (remaining.length === members.length) return fail(res, 'Member not found', 404);
      organizationMemberRepository.replace(remaining);
      respond(res, { success: true });
    } catch (error) {
      fail(res, error instanceof Error ? error.message : String(error));
    }
  });

  router.put('/:orgId/members/:userId', async (req, res) => {
    try {
      const members = organizationMemberRepository.list();
      const matches = (m: OrganizationMember) =>
        m.orgId === req.params.orgId && m.userId === req.params.userId;
      if (!members.some(matches)) return fail(res, 'Member not found', 404);
      const updated = members.map((m) => (matches(m) ? { ...m, ...req.body, updatedAt: now() } : m));
      organizationMemberRepository.replace(updated);
      respond(res, updated.find(matches));
    } catch (error) {
      fail(res, error instanceof Error ? error.message : String(error));
    }
  });

  return router;
}
