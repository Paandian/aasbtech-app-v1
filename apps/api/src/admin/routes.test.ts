import express, { type Express } from 'express';
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';

import { errorHandler } from '../http/error-handler.js';
import { requestId } from '../http/request-id.js';

import { adminRouter } from './routes.js';

import type { AuthContext } from '../auth/context.js';
import type { PrismaClient } from '../generated/prisma/client.js';
import type { AdminAuditService } from './audit-log.js';
import type { AdminMasterService } from './master.js';
import type { AdminUserService } from './users.js';
import type { AdminMasterDetail, AdminUser } from '@aasb/contracts';

const superAdmin: AuthContext = {
  user_id: 1n,
  tenant_id: 1n,
  roles: ['super_admin'],
  permissions: ['admin.users', 'admin.masterdata', 'admin.settings', 'admin.jobs', 'admin.audit'],
  branch_ids: [],
};

const auditor: AuthContext = {
  user_id: 2n,
  tenant_id: 1n,
  roles: ['admin'],
  permissions: ['admin.audit'],
  branch_ids: [],
};

const reader: AuthContext = {
  user_id: 3n,
  tenant_id: 1n,
  roles: ['manager'],
  permissions: ['casefile.read.all'],
  branch_ids: [],
};

const USER: AdminUser = {
  id: 9,
  username: 'aa_new',
  full_name: 'New Adjuster',
  email: 'new@aasb.local',
  phone: null,
  position: null,
  employee_id: null,
  user_code: null,
  is_active: true,
  mfa_enabled: false,
  last_seen_at: null,
  roles: ['adjuster'],
  branches: [{ id: 2, code: 'KL', name: 'HQ Kuala Lumpur' }],
  departments: [],
  nric_on_file: false,
  created_at: '2026-11-26T00:00:00.000Z',
  updated_at: '2026-11-26T00:00:00.000Z',
};

/** Every model the overview touches, returning zero, plus a fake service for the user routes. */
const prisma = {
  user: { count: async () => 0 },
  branch: { count: async () => 0 },
  department: { count: async () => 0 },
  insurer: { count: async () => 0 },
  casefile: { count: async () => 0 },
  integrationRow: { count: async () => 0 },
  jobRun: { count: async () => 0, findFirst: async () => null },
  document: { count: async () => 0 },
} as unknown as PrismaClient;

function makeUsers(): AdminUserService {
  return {
    list: vi.fn(async () => ({ data: [USER], meta: { page: 1, page_size: 25, total: 1 } })),
    get: vi.fn(async () => USER),
    reference: vi.fn(async () => ({
      branches: [{ id: 2, code: 'KL', name: 'HQ Kuala Lumpur', is_active: true }],
      departments: [],
    })),
    roles: vi.fn(async () => []),
    create: vi.fn(async () => ({ data: USER, meta: { invitation_sent: true } })),
    update: vi.fn(async () => USER),
    setStatus: vi.fn(async () => ({ ...USER, is_active: false })),
    sendReset: vi.fn(async () => true),
    resetMfa: vi.fn(async () => undefined),
  };
}

const MASTER_DETAIL: AdminMasterDetail = {
  id: 3,
  entity: 'branch',
  code: 'KL',
  name: 'HQ Kuala Lumpur',
  is_active: true,
  description: null,
  former_name: null,
  address_line_1: null,
  address_line_2: null,
  address_line_3: null,
  office_phone: null,
  mobile: null,
  email: null,
  name_en: null,
  name_ms: null,
  department_id: null,
  state_id: null,
  insurer_id: null,
  file_classification_id: null,
  alert_days: null,
  max_days: null,
  effective_from: null,
  effective_to: null,
  created_at: '2026-11-26T00:00:00.000Z',
  updated_at: '2026-11-26T00:00:00.000Z',
};

function makeMaster(): AdminMasterService {
  return {
    list: vi.fn(async () => ({ data: [], meta: { page: 1, page_size: 25, total: 0 } })),
    detail: vi.fn(async () => MASTER_DETAIL),
    create: vi.fn(async () => MASTER_DETAIL),
    update: vi.fn(async () => MASTER_DETAIL),
    reference: vi.fn(async () => ({ departments: [], states: [], insurers: [], classifications: [] })),
  };
}

function makeAudit(): AdminAuditService {
  return {
    list: vi.fn(async () => ({ data: [], meta: { page: 1, page_size: 50, total: 0 } })),
    exportCsv: vi.fn(async () => 'Occurred at,Actor\r\n'),
  };
}

function appWith(
  auth: AuthContext | null,
  users: AdminUserService = makeUsers(),
  master: AdminMasterService = makeMaster(),
  audit: AdminAuditService = makeAudit(),
): Express {
  const app = express();
  app.use(requestId);
  app.use(express.json());
  app.use((req, _res, next) => {
    if (auth) req.auth = auth;
    next();
  });
  app.use('/admin', adminRouter({ prisma, users, master, audit }));
  app.use(errorHandler);
  return app;
}

describe('admin routes', () => {
  it('refuses a user with no admin permission', async () => {
    const response = await request(appWith(reader)).get('/admin/overview');
    expect(response.status).toBe(403);
    expect(response.body.error.code).toBe('FORBIDDEN');
  });

  it('lets an audit-only administrator open the overview but not user management', async () => {
    const app = appWith(auditor);

    const overview = await request(app).get('/admin/overview');
    expect(overview.status).toBe(200);
    expect(overview.body.data.users).toEqual({ total: 0, active: 0 });

    const users = await request(app).get('/admin/users');
    expect(users.status).toBe(403);
  });

  it('lists users for an account manager', async () => {
    const users = makeUsers();
    const response = await request(appWith(superAdmin, users)).get('/admin/users?role=adjuster&active=true');

    expect(response.status).toBe(200);
    expect(response.body.data[0]).toMatchObject({ id: 9, username: 'aa_new' });
    expect(users.list).toHaveBeenCalledWith(
      expect.objectContaining({ user_id: 1n }),
      expect.objectContaining({ role: 'adjuster', active: 'true' }),
    );
  });

  it('rejects an unknown list filter instead of ignoring it', async () => {
    const response = await request(appWith(superAdmin)).get('/admin/users?password=secret');
    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('VALIDATION_FAILED');
  });

  it('creates a user and reports whether the invitation went out', async () => {
    const users = makeUsers();
    const response = await request(appWith(superAdmin, users))
      .post('/admin/users')
      .send({
        username: 'aa_new',
        full_name: 'New Adjuster',
        email: 'new@aasb.local',
        role_codes: ['adjuster'],
        branch_ids: [2],
      });

    expect(response.status).toBe(201);
    expect(response.body.meta).toEqual({ invitation_sent: true });
    expect(users.create).toHaveBeenCalledOnce();
  });

  it('rejects a create without a role', async () => {
    const response = await request(appWith(superAdmin))
      .post('/admin/users')
      .send({ username: 'aa_new', full_name: 'New Adjuster', email: 'new@aasb.local' });

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('VALIDATION_FAILED');
  });

  it('passes status changes through the same service', async () => {
    const users = makeUsers();
    const response = await request(appWith(superAdmin, users))
      .patch('/admin/users/9/status')
      .send({ is_active: false });

    expect(response.status).toBe(200);
    expect(response.body.data.is_active).toBe(false);
    expect(users.setStatus).toHaveBeenCalledWith(expect.anything(), 9n, false, expect.anything());
  });

  it('requires an authenticated caller', async () => {
    const response = await request(appWith(null)).get('/admin/overview');
    expect(response.status).toBe(401);
  });

  it('lists a master entity with the caller and parsed filters', async () => {
    const master = makeMaster();
    const response = await request(appWith(superAdmin, makeUsers(), master)).get(
      '/admin/master/branch?active=true&page=2',
    );

    expect(response.status).toBe(200);
    expect(master.list).toHaveBeenCalledWith(
      expect.objectContaining({ user_id: 1n }),
      'branch',
      expect.objectContaining({ active: 'true', page: 2 }),
    );
  });

  it('serves the master reference before treating the segment as an entity', async () => {
    const master = makeMaster();
    const response = await request(appWith(superAdmin, makeUsers(), master)).get('/admin/master/reference');

    expect(response.status).toBe(200);
    expect(response.body.data).toEqual({ departments: [], states: [], insurers: [], classifications: [] });
    expect(master.reference).toHaveBeenCalledOnce();
  });

  it('rejects an unknown master entity', async () => {
    const response = await request(appWith(superAdmin)).get('/admin/master/branches');
    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('VALIDATION_FAILED');
  });

  it('rejects an unknown master filter', async () => {
    const response = await request(appWith(superAdmin)).get('/admin/master/branch?password=secret');
    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('VALIDATION_FAILED');
  });

  it('creates a master row through the same router', async () => {
    const master = makeMaster();
    const response = await request(appWith(superAdmin, makeUsers(), master))
      .post('/admin/master/branch')
      .send({ code: 'TEST-HQ', name: 'Test HQ' });

    expect(response.status).toBe(201);
    expect(master.create).toHaveBeenCalledWith(
      expect.anything(),
      'branch',
      { code: 'TEST-HQ', name: 'Test HQ' },
      expect.anything(),
    );
  });

  it('deactivates a master row with a patch', async () => {
    const master = makeMaster();
    const response = await request(appWith(superAdmin, makeUsers(), master))
      .patch('/admin/master/branch/3')
      .send({ is_active: false });

    expect(response.status).toBe(200);
    expect(master.update).toHaveBeenCalledWith(
      expect.anything(),
      'branch',
      3n,
      { is_active: false },
      expect.anything(),
    );
  });

  it('refuses master data to an audit-only administrator', async () => {
    const response = await request(appWith(auditor)).get('/admin/master/branch');
    expect(response.status).toBe(403);
    expect(response.body.error.code).toBe('FORBIDDEN');
  });

  it('lists global audit rows for an audit-only administrator', async () => {
    const audit = makeAudit();
    const response = await request(appWith(auditor, makeUsers(), makeMaster(), audit)).get(
      '/admin/audit?tab=casefile&source=MIGRATION&order=oldest&from=2026-01-01&to=2026-01-31&casefile=AA/TPBI/BI/236982/26/KL',
    );

    expect(response.status).toBe(200);
    expect(audit.list).toHaveBeenCalledWith(
      expect.objectContaining({ roles: ['admin'] }),
      expect.objectContaining({
        tab: 'casefile',
        source: 'MIGRATION',
        order: 'oldest',
        from: '2026-01-01',
        to: '2026-01-31',
        casefile: 'AA/TPBI/BI/236982/26/KL',
      }),
    );
  });

  it('rejects an unknown audit filter', async () => {
    const response = await request(appWith(auditor)).get('/admin/audit?password=secret');
    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('VALIDATION_FAILED');
  });

  it('serves the audit CSV from the export endpoint', async () => {
    const audit = makeAudit();
    const response = await request(appWith(superAdmin, makeUsers(), makeMaster(), audit)).get(
      '/admin/audit/export?tab=security',
    );

    expect(response.status).toBe(200);
    expect(response.headers['content-type']).toContain('text/csv');
    expect(response.headers['content-disposition']).toContain('attachment');
    expect(response.text).toContain('Occurred at');
    expect(audit.exportCsv).toHaveBeenCalledOnce();
  });
});
