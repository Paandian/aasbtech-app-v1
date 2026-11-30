import express, { type Express } from 'express';
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';

import { errorHandler } from '../http/error-handler.js';
import { requestId } from '../http/request-id.js';

import { adminRouter } from './routes.js';

import type { AuthContext } from '../auth/context.js';
import type { BulletinService } from '../bulletins/service.js';
import type { PrismaClient } from '../generated/prisma/client.js';
import type { AdminAuditService } from './audit-log.js';
import type { AdminIntegrationsService } from './integrations.js';
import type { AdminMasterService } from './master.js';
import type { AdminSystemServices } from './routes.js';
import type { AdminTenantService } from './tenant.js';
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

const settingsAdmin: AuthContext = {
  user_id: 4n,
  tenant_id: 1n,
  roles: ['admin'],
  permissions: ['admin.settings'],
  branch_ids: [],
};

const jobsAdmin: AuthContext = {
  user_id: 5n,
  tenant_id: 1n,
  roles: ['admin'],
  permissions: ['admin.jobs'],
  branch_ids: [],
};

const integrationViewer: AuthContext = {
  user_id: 6n,
  tenant_id: 1n,
  roles: ['admin'],
  permissions: ['integration.view'],
  branch_ids: [],
};

const integrationApprover: AuthContext = {
  user_id: 7n,
  tenant_id: 1n,
  roles: ['admin'],
  permissions: ['integration.view', 'integration.approve'],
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

function makeIntegrations(): AdminIntegrationsService {
  return {
    batches: vi.fn(),
    rows: vi.fn(),
    detail: vi.fn(),
    approve: vi.fn(),
    reject: vi.fn(),
  } as unknown as AdminIntegrationsService;
}

function makeLiveIntegrations() {
  const integrations = {
    batches: vi.fn(async () => ({ data: [], meta: { page: 1, page_size: 25, total: 0 } })),
    rows: vi.fn(async () => ({
      data: [],
      meta: { page: 1, page_size: 25, total: 0 },
      summary: { pending: 0, approved: 0, rejected: 0, error: 0 },
    })),
    detail: vi.fn(async () => ({ id: 11 })),
    approve: vi.fn(async () => ({ id: 11, status: 'APPROVED' })),
    reject: vi.fn(async () => ({ id: 11, status: 'REJECTED' })),
  };
  return { integrations: integrations as unknown as AdminIntegrationsService, calls: integrations };
}

/** The system routes are covered separately; any call here in an existing test is a wiring mistake. */
function makeSystem(): AdminSystemServices {
  return {
    settings: { get: vi.fn(), update: vi.fn() },
    email: { info: vi.fn(), sendTest: vi.fn() },
    jobs: { get: vi.fn(), retryOutbox: vi.fn() },
    sessions: { list: vi.fn(), revoke: vi.fn() },
    operations: { storage: vi.fn(), status: vi.fn() },
  } as unknown as AdminSystemServices;
}

function makeTenant() {
  const tenant = {
    get: vi.fn(async () => ({})),
    update: vi.fn(async () => ({})),
    publicProfile: vi.fn(async () => ({})),
  };
  return { tenant: tenant as unknown as AdminTenantService, calls: tenant };
}

function makeBulletins() {
  const bulletins = {
    adminList: vi.fn(async () => ({ data: [], meta: { page: 1, page_size: 25, total: 0 } })),
    adminDetail: vi.fn(async () => ({ id: 5 })),
    adminCreate: vi.fn(async () => ({ id: 5 })),
    adminUpdate: vi.fn(async () => ({ id: 5 })),
    adminReference: vi.fn(async () => ({ roles: [], branches: [] })),
    publicFeed: vi.fn(async () => []),
    workspaceFeed: vi.fn(async () => []),
  };
  return { bulletins: bulletins as unknown as BulletinService, calls: bulletins };
}

function appWith(
  auth: AuthContext | null,
  users: AdminUserService = makeUsers(),
  master: AdminMasterService = makeMaster(),
  audit: AdminAuditService = makeAudit(),
  system: AdminSystemServices = makeSystem(),
  integrations: AdminIntegrationsService = makeIntegrations(),
  tenant: AdminTenantService = makeTenant().tenant,
  bulletins: BulletinService = makeBulletins().bulletins,
): Express {
  const app = express();
  app.use(requestId);
  app.use(express.json());
  app.use((req, _res, next) => {
    if (auth) req.auth = auth;
    next();
  });
  app.use('/admin', adminRouter({ prisma, users, master, audit, system, integrations, tenant, bulletins }));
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
    const response = await request(appWith(superAdmin, users)).get(
      '/admin/users?role=adjuster&active=true&branch_id=2&department_id=3',
    );

    expect(response.status).toBe(200);
    expect(response.body.data[0]).toMatchObject({ id: 9, username: 'aa_new' });
    expect(users.list).toHaveBeenCalledWith(
      expect.objectContaining({ user_id: 1n }),
      expect.objectContaining({ role: 'adjuster', active: 'true', branch_id: 2, department_id: 3 }),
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

function makeLiveSystem() {
  const system = {
    settings: {
      get: vi.fn(async () => ({})),
      update: vi.fn(async () => ({})),
    },
    email: {
      info: vi.fn(async () => ({})),
      sendTest: vi.fn(async () => ({})),
    },
    jobs: {
      get: vi.fn(async () => ({})),
      retryOutbox: vi.fn(async () => ({})),
    },
    sessions: {
      list: vi.fn(async () => ({ data: [], meta: { page: 1, page_size: 25, total: 0 } })),
      revoke: vi.fn(async () => ({ family_id: 'family_12345678', revoked: true })),
    },
    operations: {
      storage: vi.fn(async () => ({})),
      status: vi.fn(async () => ({})),
    },
  };
  return { system: system as unknown as AdminSystemServices, calls: system };
}

describe('system operations routes', () => {
  it('refuses settings to an admin who is not a super administrator', async () => {
    const response = await request(appWith(settingsAdmin)).get('/admin/settings');
    expect(response.status).toBe(403);
    expect(response.body.error.code).toBe('FORBIDDEN');
  });

  it('refuses jobs to an admin who is not a super administrator', async () => {
    const response = await request(appWith(jobsAdmin)).get('/admin/jobs');
    expect(response.status).toBe(403);
    expect(response.body.error.code).toBe('FORBIDDEN');
  });

  it('reads and patches typed settings for a super administrator', async () => {
    const { system, calls } = makeLiveSystem();
    const app = appWith(superAdmin, makeUsers(), makeMaster(), makeAudit(), system);

    expect((await request(app).get('/admin/settings')).status).toBe(200);
    expect(calls.settings.get).toHaveBeenCalledOnce();

    const patch = await request(app).patch('/admin/settings').send({ 'maintenance.enabled': true });
    expect(patch.status).toBe(200);
    expect(calls.settings.update).toHaveBeenCalledOnce();

    const invalid = await request(app).patch('/admin/settings').send({ 'email.smtp_password': 'secret' });
    expect(invalid.status).toBe(400);
  });

  it('serves email, jobs, sessions, storage and status to a super administrator', async () => {
    const { system, calls } = makeLiveSystem();
    const app = appWith(superAdmin, makeUsers(), makeMaster(), makeAudit(), system);

    expect((await request(app).get('/admin/email')).status).toBe(200);
    expect(calls.email.info).toHaveBeenCalledOnce();

    const testEmail = await request(app).post('/admin/email/test').send({ to: 'ops@example.test' });
    expect(testEmail.status).toBe(200);
    expect(calls.email.sendTest).toHaveBeenCalledOnce();

    expect((await request(app).get('/admin/jobs?status=FAILED')).status).toBe(200);
    expect(calls.jobs.get).toHaveBeenCalledOnce();

    const retry = await request(app).post('/admin/jobs/outbox/5/retry');
    expect(retry.status).toBe(200);
    expect(calls.jobs.retryOutbox).toHaveBeenCalledWith(expect.anything(), 5n, expect.anything());

    expect((await request(app).get('/admin/sessions?q=admin')).status).toBe(200);
    expect(calls.sessions.list).toHaveBeenCalledOnce();

    const revoke = await request(app).delete('/admin/sessions/family_12345678');
    expect(revoke.status).toBe(200);
    expect(calls.sessions.revoke).toHaveBeenCalledWith(expect.anything(), 'family_12345678', expect.anything());

    expect((await request(app).get('/admin/storage')).status).toBe(200);
    expect(calls.operations.storage).toHaveBeenCalledOnce();

    expect((await request(app).get('/admin/status')).status).toBe(200);
    expect(calls.operations.status).toHaveBeenCalledOnce();
  });
});

describe('tenant profile routes', () => {
  it('lets a super administrator read and update the tenant profile', async () => {
    const { tenant, calls } = makeTenant();
    const app = appWith(superAdmin, makeUsers(), makeMaster(), makeAudit(), makeSystem(), makeIntegrations(), tenant);

    expect((await request(app).get('/admin/tenant')).status).toBe(200);
    expect(calls.get).toHaveBeenCalledWith(expect.objectContaining({ tenant_id: 1n }));

    const update = await request(app)
      .patch('/admin/tenant')
      .send({ name: 'Associated Adjusters Malaysia', slug: 'AASB-MY', footer_note: 'Licence 123' });

    expect(update.status).toBe(200);
    expect(calls.update).toHaveBeenCalledWith(
      expect.anything(),
      { name: 'Associated Adjusters Malaysia', slug: 'aasb-my', footer_note: 'Licence 123' },
      expect.anything(),
    );
  });

  it('keeps tenant branding to super administrators', async () => {
    const app = appWith(settingsAdmin);

    expect((await request(app).get('/admin/tenant')).status).toBe(403);
    expect((await request(app).patch('/admin/tenant').send({ name: 'Another Firm' })).status).toBe(403);
  });

  it('rejects an empty or malformed profile update', async () => {
    const app = appWith(superAdmin);

    expect((await request(app).patch('/admin/tenant').send({})).status).toBe(400);
    expect((await request(app).patch('/admin/tenant').send({ slug: 'Not A Slug' })).status).toBe(400);
    expect((await request(app).patch('/admin/tenant').send({ logo_url: 'not-a-url' })).status).toBe(400);
    expect((await request(app).patch('/admin/tenant').send({ logo_url: 'http://example.test/logo.svg' })).status).toBe(
      400,
    );
  });

  it('refuses the profile to a caller with no admin permission', async () => {
    const response = await request(appWith(reader)).get('/admin/tenant');
    expect(response.status).toBe(403);
  });
});

describe('bulletin routes', () => {
  it('lists, references, creates and updates for a master-data administrator', async () => {
    const { bulletins, calls } = makeBulletins();
    const app = appWith(
      superAdmin,
      makeUsers(),
      makeMaster(),
      makeAudit(),
      makeSystem(),
      makeIntegrations(),
      makeTenant().tenant,
      bulletins,
    );

    expect((await request(app).get('/admin/bulletins?status=ACTIVE&severity=warning')).status).toBe(200);
    expect(calls.adminList).toHaveBeenCalledWith(expect.anything(), {
      page: 1,
      page_size: 25,
      status: 'ACTIVE',
      severity: 'warning',
    });

    expect((await request(app).get('/admin/bulletins/reference')).status).toBe(200);
    expect(calls.adminReference).toHaveBeenCalledOnce();

    const create = await request(app)
      .post('/admin/bulletins')
      .send({
        title: 'Office closed',
        body: 'The office is closed on Friday.',
        severity: 'warning',
        audience_roles: ['manager'],
        is_active: true,
      });
    expect(create.status).toBe(201);
    expect(calls.adminCreate).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ title: 'Office closed', severity: 'warning', audience_roles: ['manager'] }),
      expect.anything(),
    );

    const update = await request(app).patch('/admin/bulletins/5').send({ is_active: false });
    expect(update.status).toBe(200);
    expect(calls.adminUpdate).toHaveBeenCalledWith(expect.anything(), 5n, { is_active: false }, expect.anything());
  });

  it('refuses bulletin management without admin.masterdata', async () => {
    const app = appWith(settingsAdmin);

    expect((await request(app).get('/admin/bulletins')).status).toBe(403);
    expect((await request(app).post('/admin/bulletins').send({ title: 'x', body: 'y' })).status).toBe(403);
  });

  it('rejects an invalid window or empty update', async () => {
    const app = appWith(superAdmin);

    const badWindow = await request(app)
      .post('/admin/bulletins')
      .send({ title: 'Notice', body: 'Body', starts_at: '2026-12-02T00:00:00Z', expires_at: '2026-12-01T00:00:00Z' });
    expect(badWindow.status).toBe(400);

    expect((await request(app).patch('/admin/bulletins/5').send({})).status).toBe(400);
    expect((await request(app).get('/admin/bulletins/not-a-number')).status).toBe(400);
  });
});

describe('integration routes', () => {
  it('lists batches, lists rows and opens a row detail for a viewer', async () => {
    const { integrations, calls } = makeLiveIntegrations();
    const app = appWith(integrationViewer, makeUsers(), makeMaster(), makeAudit(), makeSystem(), integrations);

    expect((await request(app).get('/admin/integration/batches?page=1')).status).toBe(200);
    expect(calls.batches).toHaveBeenCalledOnce();

    expect((await request(app).get('/admin/integration/rows?status=PENDING&q=MER')).status).toBe(200);
    expect(calls.rows).toHaveBeenCalledOnce();

    expect((await request(app).get('/admin/integration/rows/11')).status).toBe(200);
    expect(calls.detail).toHaveBeenCalledWith(expect.anything(), 11n);
  });

  it('refuses approve/reject to a view-only caller', async () => {
    const app = appWith(integrationViewer);
    expect((await request(app).post('/admin/integration/rows/11/approve').send({})).status).toBe(403);
    expect((await request(app).post('/admin/integration/rows/11/reject').send({ comment: 'No' })).status).toBe(403);
  });

  it('approves and rejects through the approver permission', async () => {
    const { integrations, calls } = makeLiveIntegrations();
    const app = appWith(integrationApprover, makeUsers(), makeMaster(), makeAudit(), makeSystem(), integrations);

    const approve = await request(app).post('/admin/integration/rows/11/approve').send({ comment: 'Looks right' });
    expect(approve.status).toBe(200);
    expect(calls.approve).toHaveBeenCalledWith(expect.anything(), 11n, { comment: 'Looks right' }, expect.anything());

    const reject = await request(app).post('/admin/integration/rows/11/reject').send({ comment: 'Duplicate' });
    expect(reject.status).toBe(200);
    expect(calls.reject).toHaveBeenCalledWith(expect.anything(), 11n, { comment: 'Duplicate' }, expect.anything());

    const missingReason = await request(app).post('/admin/integration/rows/11/reject').send({});
    expect(missingReason.status).toBe(400);
  });

  it('rejects an unknown row filter', async () => {
    const response = await request(appWith(integrationViewer)).get('/admin/integration/rows?password=secret');
    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('VALIDATION_FAILED');
  });

  it('keeps the rest of the admin surface closed to an integration-only reviewer', async () => {
    const app = appWith(integrationViewer);
    expect((await request(app).get('/admin/overview')).status).toBe(403);
    expect((await request(app).get('/admin/users')).status).toBe(403);
  });
});
