import express, { type Express } from 'express';
import request from 'supertest';
import { describe, expect, it } from 'vitest';

import { errorHandler } from '../http/error-handler.js';
import { requestId } from '../http/request-id.js';

import { dashboardRouter } from './routes.js';

import type { AuthContext } from '../auth/context.js';
import type { DirectorDashboardService } from './director.js';
import type { DirectorDashboard } from '@aasb/contracts';

const auth: AuthContext = {
  user_id: 5n,
  tenant_id: 1n,
  roles: ['director'],
  permissions: ['dashboard.director.view'],
  branch_ids: [],
};

const dashboard: DirectorDashboard = {
  generated_at: '2026-11-30T00:00:00.000Z',
  definitions: { active_files: 'Active files' },
  pulse: {
    active_files: 10,
    new_this_month: 2,
    closed_this_month: 1,
    average_open_days: 12.5,
    average_days_to_close: 9,
    tat_alert: 1,
    tat_overdue: 2,
    tat_compliance_pct: 80,
  },
  invoiced_mtd: '1000.00',
  invoiced_ytd: '5000.00',
  branches: [],
  departments: [],
  insurers: [],
  trend: [],
};

function appWith(service: Partial<DirectorDashboardService> = {}, context: AuthContext | null = auth): Express {
  const base: DirectorDashboardService = { get: async () => dashboard };
  const app = express();
  app.use(requestId);
  app.use(express.json());
  app.use((req, _res, next) => {
    if (context) req.auth = context;
    next();
  });
  app.use('/dashboard', dashboardRouter({ ...base, ...service }));
  app.use(errorHandler);
  return app;
}

describe('director dashboard', () => {
  it('returns the macro payload to a director permission', async () => {
    const response = await request(appWith()).get('/dashboard/director');
    expect(response.status).toBe(200);
    expect(response.body.data.pulse.active_files).toBe(10);
  });

  it('refuses a caller without dashboard.director.view', async () => {
    const response = await request(appWith({}, { ...auth, permissions: ['report.view'] })).get('/dashboard/director');
    expect(response.status).toBe(403);
  });

  it('requires authentication', async () => {
    const response = await request(appWith({}, null)).get('/dashboard/director');
    expect(response.status).toBe(401);
  });
});
