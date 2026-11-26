import express from 'express';
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';

import { errorHandler } from '../http/error-handler.js';

import { publicSystemRouter } from './routes.js';

import type { AdminTenantService } from '../admin/tenant.js';
import type { MaintenanceService } from './maintenance.js';

const TENANT = {
  id: 1,
  code: 'AASB',
  name: 'Associated Adjusters Sdn Bhd',
  slug: 'aasb',
  short_name: 'AASB',
  footer_note: 'Licensed Loss Adjusters & Investigators',
  logo_url: null,
};

function appWith(publicProfile = vi.fn(async () => TENANT)) {
  const maintenance = {
    forPublic: vi.fn(async () => ({ active: false, message: '', starts_at: null, ends_at: null })),
  } as unknown as MaintenanceService;
  const tenant = { publicProfile } as unknown as AdminTenantService;

  const app = express();
  app.use(express.json());
  app.use('/public', publicSystemRouter({ maintenance, tenant }));
  app.use(errorHandler);
  return { app, publicProfile };
}

describe('public system routes', () => {
  it('serves the tenant branding without a session', async () => {
    const { app, publicProfile } = appWith();

    const response = await request(app).get('/public/tenant');

    expect(response.status).toBe(200);
    expect(response.body.data).toMatchObject({ slug: 'aasb', name: 'Associated Adjusters Sdn Bhd' });
    expect(publicProfile).toHaveBeenCalledWith(undefined);
  });

  it('passes an explicit workspace slug through', async () => {
    const { app, publicProfile } = appWith();

    expect((await request(app).get('/public/tenant?slug=second-firm')).status).toBe(200);

    expect(publicProfile).toHaveBeenCalledWith('second-firm');
  });

  it('still serves the maintenance banner', async () => {
    const { app } = appWith();

    const response = await request(app).get('/public/maintenance');

    expect(response.status).toBe(200);
    expect(response.body.data).toMatchObject({ active: false });
  });
});
