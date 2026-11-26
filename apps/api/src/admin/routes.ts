import {
  ADMIN_AREA_PERMISSIONS,
  AdminAuditListQuerySchema,
  AdminMasterEntitySchema,
  AdminMasterListQuerySchema,
  AdminUserCreateSchema,
  AdminUserListQuerySchema,
  AdminUserStatusSchema,
  AdminUserUpdateSchema,
} from '@aasb/contracts';
import { Router } from 'express';

import { requirePermission } from '../auth/require-permission.js';
import { AppError } from '../http/errors.js';

import { loadAdminOverview } from './overview.js';

import type { AuthContext } from '../auth/context.js';
import type { PrismaClient } from '../generated/prisma/client.js';
import type { AdminAuditService } from './audit-log.js';
import type { AdminMasterService } from './master.js';
import type { AdminRequestContext, AdminUserService } from './users.js';
import type { Request, RequestHandler } from 'express';

function parseId(raw: unknown): bigint {
  const value = Number(raw);
  if (!Number.isSafeInteger(value) || value <= 0) {
    throw new AppError('INVALID_REQUEST', 'Ids are positive integers');
  }
  return BigInt(value);
}

function requireAuth(req: Request): AuthContext {
  if (!req.auth) throw AppError.unauthenticated();
  return req.auth;
}

function requestContext(req: Request): AdminRequestContext {
  return { ip: req.ip, user_agent: req.get('user-agent') };
}

/**
 * Any admin permission opens the area; each module still declares its own. This is the difference between "the Admin
 * link is visible" and "this user may manage accounts".
 */
const requireAdminArea: RequestHandler = (req, _res, next) => {
  const auth = req.auth;
  if (!auth) throw AppError.unauthenticated();
  if (!ADMIN_AREA_PERMISSIONS.some((permission) => auth.permissions.includes(permission))) {
    throw AppError.forbidden('You do not have access to administration');
  }
  next();
};

export type AdminRouterDeps = {
  prisma: PrismaClient;
  users: AdminUserService;
  master: AdminMasterService;
  audit: AdminAuditService;
};

/**
 * `/api/v1/admin/*`. The layout is guarded by any admin permission, then every route adds its module permission.
 * Guards inside the service cover the rules a permission cannot express (last super administrator, self-deactivation).
 */
export function adminRouter({ prisma, users, master, audit }: AdminRouterDeps): Router {
  const router = Router();

  router.use(requireAdminArea);

  router.get('/overview', async (req, res) => {
    const auth = requireAuth(req);
    res.json({ data: await loadAdminOverview(prisma, auth) });
  });

  // Global audit. Export is a separate, super-only endpoint; the list stays paginated and read-only.
  router.get('/audit/export', requirePermission('admin.audit'), async (req, res) => {
    const auth = requireAuth(req);
    const query = AdminAuditListQuerySchema.parse(req.query);
    const csv = await audit.exportCsv(auth, query);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="audit-${new Date().toISOString().slice(0, 10)}.csv"`);
    res.send(csv);
  });

  router.get('/audit', requirePermission('admin.audit'), async (req, res) => {
    const auth = requireAuth(req);
    const query = AdminAuditListQuerySchema.parse(req.query);
    res.json(await audit.list(auth, query));
  });

  // Master data. `/master/reference` must precede `/:entity` so "reference" is never read as an entity name.
  router.get('/master/reference', requirePermission('admin.masterdata'), async (req, res) => {
    const auth = requireAuth(req);
    res.json({ data: await master.reference(auth) });
  });

  router.get('/master/:entity', requirePermission('admin.masterdata'), async (req, res) => {
    const auth = requireAuth(req);
    const entity = AdminMasterEntitySchema.parse(req.params['entity']);
    const query = AdminMasterListQuerySchema.parse(req.query);
    res.json(await master.list(auth, entity, query));
  });

  router.post('/master/:entity', requirePermission('admin.masterdata'), async (req, res) => {
    const auth = requireAuth(req);
    const entity = AdminMasterEntitySchema.parse(req.params['entity']);
    res.status(201).json({ data: await master.create(auth, entity, req.body, requestContext(req)) });
  });

  router.get('/master/:entity/:id', requirePermission('admin.masterdata'), async (req, res) => {
    const auth = requireAuth(req);
    const entity = AdminMasterEntitySchema.parse(req.params['entity']);
    res.json({ data: await master.detail(auth, entity, parseId(req.params['id'])) });
  });

  router.patch('/master/:entity/:id', requirePermission('admin.masterdata'), async (req, res) => {
    const auth = requireAuth(req);
    const entity = AdminMasterEntitySchema.parse(req.params['entity']);
    res.json({
      data: await master.update(auth, entity, parseId(req.params['id']), req.body, requestContext(req)),
    });
  });

  router.get('/roles', requirePermission('admin.users'), async (req, res) => {
    const auth = requireAuth(req);
    res.json({ data: await users.roles(auth) });
  });

  // Before `/users/:id`, so "reference" is never read as an id.
  router.get('/users/reference', requirePermission('admin.users'), async (req, res) => {
    const auth = requireAuth(req);
    res.json({ data: await users.reference(auth) });
  });

  router.get('/users', requirePermission('admin.users'), async (req, res) => {
    const auth = requireAuth(req);
    const query = AdminUserListQuerySchema.parse(req.query);
    res.json(await users.list(auth, query));
  });

  router.post('/users', requirePermission('admin.users'), async (req, res) => {
    const auth = requireAuth(req);
    const input = AdminUserCreateSchema.parse(req.body);
    const result = await users.create(auth, input, requestContext(req));
    res.status(201).json(result);
  });

  router.get('/users/:id', requirePermission('admin.users'), async (req, res) => {
    const auth = requireAuth(req);
    res.json({ data: await users.get(auth, parseId(req.params['id'])) });
  });

  router.patch('/users/:id', requirePermission('admin.users'), async (req, res) => {
    const auth = requireAuth(req);
    const patch = AdminUserUpdateSchema.parse(req.body);
    res.json({ data: await users.update(auth, parseId(req.params['id']), patch, requestContext(req)) });
  });

  router.patch('/users/:id/status', requirePermission('admin.users'), async (req, res) => {
    const auth = requireAuth(req);
    const { is_active: isActive } = AdminUserStatusSchema.parse(req.body);
    res.json({ data: await users.setStatus(auth, parseId(req.params['id']), isActive, requestContext(req)) });
  });

  // An invite and a password reset are the same single-use link; the action name differs for the audit trail.
  router.post('/users/:id/invite', requirePermission('admin.users'), async (req, res) => {
    const auth = requireAuth(req);
    const sent = await users.sendReset(auth, parseId(req.params['id']), requestContext(req));
    res.status(200).json({ data: { sent } });
  });

  router.post('/users/:id/reset-password', requirePermission('admin.users'), async (req, res) => {
    const auth = requireAuth(req);
    const sent = await users.sendReset(auth, parseId(req.params['id']), requestContext(req));
    res.status(200).json({ data: { sent } });
  });

  // Super-only is enforced in the service, which also revokes the user's sessions.
  router.post('/users/:id/mfa-reset', requirePermission('admin.users'), async (req, res) => {
    const auth = requireAuth(req);
    await users.resetMfa(auth, parseId(req.params['id']), requestContext(req));
    res.status(204).end();
  });

  return router;
}
