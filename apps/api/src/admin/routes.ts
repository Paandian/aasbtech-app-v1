import {
  ADMIN_AREA_PERMISSIONS,
  AdminAuditListQuerySchema,
  AdminBulletinCreateSchema,
  AdminBulletinListQuerySchema,
  AdminBulletinUpdateSchema,
  AdminEmailTestSchema,
  AdminIntegrationApproveSchema,
  AdminIntegrationBatchListQuerySchema,
  AdminIntegrationBulkIdsSchema,
  AdminIntegrationBulkRejectSchema,
  AdminIntegrationHousekeepingRunSchema,
  AdminIntegrationRejectSchema,
  AdminIntegrationRowListQuerySchema,
  AdminJobListQuerySchema,
  AdminMasterEntitySchema,
  AdminMasterListQuerySchema,
  AdminSessionListQuerySchema,
  AdminSettingsUpdateSchema,
  AdminUserCreateSchema,
  AdminUserListQuerySchema,
  AdminUserStatusSchema,
  AdminUserUpdateSchema,
  TenantProfileUpdateSchema,
} from '@aasb/contracts';
import { Router } from 'express';

import { requirePermission } from '../auth/require-permission.js';
import { AppError } from '../http/errors.js';

import { loadAdminOverview } from './overview.js';

import type { AuthContext } from '../auth/context.js';
import type { BulletinService } from '../bulletins/service.js';
import type { PrismaClient } from '../generated/prisma/client.js';
import type { AdminAuditService } from './audit-log.js';
import type { AdminEmailService } from './email.js';
import type { AdminIntegrationsService } from './integrations.js';
import type { AdminJobsService } from './jobs.js';
import type { AdminMasterService } from './master.js';
import type { AdminOperationsService } from './operations.js';
import type { AdminSessionsService } from './sessions.js';
import type { AdminSettingsService } from './settings.js';
import type { AdminTenantService } from './tenant.js';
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
 * link is visible" and "this user may manage accounts". The integration queue is a reviewer module outside the admin
 * surface, so its paths skip this guard and rely on `integration.view`/`integration.approve` instead.
 */
const requireAdminArea: RequestHandler = (req, _res, next) => {
  const auth = req.auth;
  if (!auth) throw AppError.unauthenticated();
  if (req.path === '/integration' || req.path.startsWith('/integration/')) {
    next();
    return;
  }
  if (!ADMIN_AREA_PERMISSIONS.some((permission) => auth.permissions.includes(permission))) {
    throw AppError.forbidden('You do not have access to administration');
  }
  next();
};

/**
 * The System tier is super-administrator only. `admin.settings` and `admin.jobs` already exclude the seeded `admin`
 * role, but this asserts the role as well: a future permission grant must not widen the system surface by accident.
 */
const requireSuperAdmin: RequestHandler = (req, _res, next) => {
  const auth = req.auth;
  if (!auth) throw AppError.unauthenticated();
  if (!auth.roles.includes('super_admin')) {
    throw AppError.forbidden('Only a super administrator can use system operations');
  }
  next();
};

export type AdminSystemServices = {
  settings: AdminSettingsService;
  email: AdminEmailService;
  jobs: AdminJobsService;
  sessions: AdminSessionsService;
  operations: AdminOperationsService;
};

export type AdminRouterDeps = {
  prisma: PrismaClient;
  users: AdminUserService;
  master: AdminMasterService;
  audit: AdminAuditService;
  system: AdminSystemServices;
  integrations: AdminIntegrationsService;
  tenant: AdminTenantService;
  bulletins: BulletinService;
};

/**
 * `/api/v1/admin/*`. The layout is guarded by any admin permission, then every route adds its module permission.
 * Guards inside the service cover the rules a permission cannot express (last super administrator, self-deactivation).
 */
export function adminRouter({
  prisma,
  users,
  master,
  audit,
  system,
  integrations,
  tenant,
  bulletins,
}: AdminRouterDeps): Router {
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

  // Bulletins. Everyone with master-data access can write; deactivate instead of delete. Reference is before `/:id`.
  router.get('/bulletins/reference', requirePermission('admin.masterdata'), async (req, res) => {
    const auth = requireAuth(req);
    res.json({ data: await bulletins.adminReference(auth) });
  });

  router.get('/bulletins', requirePermission('admin.masterdata'), async (req, res) => {
    const auth = requireAuth(req);
    const query = AdminBulletinListQuerySchema.parse(req.query);
    res.json(await bulletins.adminList(auth, query));
  });

  router.post('/bulletins', requirePermission('admin.masterdata'), async (req, res) => {
    const auth = requireAuth(req);
    const input = AdminBulletinCreateSchema.parse(req.body);
    res.status(201).json({ data: await bulletins.adminCreate(auth, input, requestContext(req)) });
  });

  router.get('/bulletins/:id', requirePermission('admin.masterdata'), async (req, res) => {
    const auth = requireAuth(req);
    res.json({ data: await bulletins.adminDetail(auth, parseId(req.params['id'])) });
  });

  router.patch('/bulletins/:id', requirePermission('admin.masterdata'), async (req, res) => {
    const auth = requireAuth(req);
    const input = AdminBulletinUpdateSchema.parse(req.body);
    res.json({ data: await bulletins.adminUpdate(auth, parseId(req.params['id']), input, requestContext(req)) });
  });

  // Integrations. View is read-only; approve/reject is a separate permission. The batch/row history is never deleted.
  router.get('/integration/batches', requirePermission('integration.view'), async (req, res) => {
    const auth = requireAuth(req);
    const query = AdminIntegrationBatchListQuerySchema.parse(req.query);
    res.json(await integrations.batches(auth, query));
  });

  router.get('/integration/rows', requirePermission('integration.view'), async (req, res) => {
    const auth = requireAuth(req);
    const query = AdminIntegrationRowListQuerySchema.parse(req.query);
    res.json(await integrations.rows(auth, query));
  });

  router.get('/integration/rows/:id', requirePermission('integration.view'), async (req, res) => {
    const auth = requireAuth(req);
    res.json({ data: await integrations.detail(auth, parseId(req.params['id'])) });
  });

  router.post('/integration/rows/:id/approve', requirePermission('integration.approve'), async (req, res) => {
    const auth = requireAuth(req);
    const input = AdminIntegrationApproveSchema.parse(req.body ?? {});
    res.json({ data: await integrations.approve(auth, parseId(req.params['id']), input, requestContext(req)) });
  });

  router.post('/integration/rows/:id/reject', requirePermission('integration.approve'), async (req, res) => {
    const auth = requireAuth(req);
    const input = AdminIntegrationRejectSchema.parse(req.body);
    res.json({ data: await integrations.reject(auth, parseId(req.params['id']), input, requestContext(req)) });
  });

  // Bulk decisions are deliberately limited to pending rows; a decided row is history.
  router.post('/integration/rows/bulk-reject', requirePermission('integration.approve'), async (req, res) => {
    const auth = requireAuth(req);
    const input = AdminIntegrationBulkRejectSchema.parse(req.body);
    res.json({ data: await integrations.bulkReject(auth, input, requestContext(req)) });
  });

  router.post('/integration/rows/bulk-delete', requirePermission('integration.approve'), async (req, res) => {
    const auth = requireAuth(req);
    const input = AdminIntegrationBulkIdsSchema.parse(req.body);
    res.json({ data: await integrations.bulkDelete(auth, input, requestContext(req)) });
  });

  router.get('/integration/housekeeping', requirePermission('integration.view'), async (req, res) => {
    const auth = requireAuth(req);
    res.json({ data: await integrations.housekeeping(auth) });
  });

  router.post(
    '/integration/housekeeping/run',
    requirePermission('integration.approve'),
    requireSuperAdmin,
    async (req, res) => {
      const auth = requireAuth(req);
      const input = AdminIntegrationHousekeepingRunSchema.parse(req.body ?? {});
      res.json({ data: await integrations.runHousekeeping(auth, input, requestContext(req)) });
    },
  );

  // System & operations. Every route is super-administrator only, independent of the permission rows.
  router.get('/settings', requirePermission('admin.settings'), requireSuperAdmin, async (req, res) => {
    const auth = requireAuth(req);
    res.json({ data: await system.settings.get(auth) });
  });

  router.patch('/settings', requirePermission('admin.settings'), requireSuperAdmin, async (req, res) => {
    const auth = requireAuth(req);
    const input = AdminSettingsUpdateSchema.parse(req.body);
    res.json({ data: await system.settings.update(auth, input, requestContext(req)) });
  });

  router.get('/email', requirePermission('admin.settings'), requireSuperAdmin, async (req, res) => {
    const auth = requireAuth(req);
    res.json({ data: await system.email.info(auth) });
  });

  router.post('/email/test', requirePermission('admin.settings'), requireSuperAdmin, async (req, res) => {
    const auth = requireAuth(req);
    const input = AdminEmailTestSchema.parse(req.body ?? {});
    res.json({ data: await system.email.sendTest(auth, input, requestContext(req)) });
  });

  router.get('/jobs', requirePermission('admin.jobs'), requireSuperAdmin, async (req, res) => {
    const auth = requireAuth(req);
    const query = AdminJobListQuerySchema.parse(req.query);
    res.json({ data: await system.jobs.get(auth, query) });
  });

  router.post('/jobs/outbox/:id/retry', requirePermission('admin.jobs'), requireSuperAdmin, async (req, res) => {
    const auth = requireAuth(req);
    res.json({ data: await system.jobs.retryOutbox(auth, parseId(req.params['id']), requestContext(req)) });
  });

  router.get('/sessions', requirePermission('admin.settings'), requireSuperAdmin, async (req, res) => {
    const auth = requireAuth(req);
    const query = AdminSessionListQuerySchema.parse(req.query);
    res.json(await system.sessions.list(auth, query));
  });

  router.delete('/sessions/:familyId', requirePermission('admin.settings'), requireSuperAdmin, async (req, res) => {
    const auth = requireAuth(req);
    res.json({ data: await system.sessions.revoke(auth, String(req.params['familyId']), requestContext(req)) });
  });

  router.get('/storage', requirePermission('admin.settings'), requireSuperAdmin, async (req, res) => {
    const auth = requireAuth(req);
    res.json({ data: await system.operations.storage(auth) });
  });

  router.get('/status', requirePermission('admin.settings'), requireSuperAdmin, async (req, res) => {
    const auth = requireAuth(req);
    res.json({ data: await system.operations.status(auth) });
  });

  // Tenant profile. Super-only branding shared by the signed-in shell and the public sign-in lookup.
  router.get('/tenant', requirePermission('admin.settings'), requireSuperAdmin, async (req, res) => {
    const auth = requireAuth(req);
    res.json({ data: await tenant.get(auth) });
  });

  router.patch('/tenant', requirePermission('admin.settings'), requireSuperAdmin, async (req, res) => {
    const auth = requireAuth(req);
    const input = TenantProfileUpdateSchema.parse(req.body);
    res.json({ data: await tenant.update(auth, input, requestContext(req)) });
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
