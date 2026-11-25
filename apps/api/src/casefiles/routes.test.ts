import express, { type Express } from 'express';
import request from 'supertest';
import { describe, expect, it } from 'vitest';

import { errorHandler } from '../http/error-handler.js';
import { requestId } from '../http/request-id.js';

import { casefileRouter } from './routes.js';

import type { AuthContext } from '../auth/context.js';
import type { CasefileStore } from './store.js';
import type { CasefileSummary } from '@aasb/contracts';

const auth: AuthContext = {
  user_id: 5n,
  tenant_id: 1n,
  roles: ['manager'],
  permissions: ['casefile.read.all'],
  branch_ids: [],
};

const summary: CasefileSummary = {
  id: 12345,
  reference: 'AA/TPBI/BI/12345/26/KL',
  phase: 'INVESTIGATION',
  work_state: 'IN_PROGRESS',
  legacy_stage: 'INVE',
  branch_id: 3,
  branch_name: 'Penang',
  department_id: 1,
  file_classification_id: 2,
  insurer_id: 9,
  insurer_name: 'Insurer Sdn Bhd',
  adjuster_name: 'A. Adjuster',
  claim_no: 'CLM-1',
  vehicle_no: 'PKR 1234',
  insured_name: 'Insured Person',
  received_at: '2026-01-02',
  invoiced_at: null,
  closed_at: null,
  is_flagged: false,
  row_version: 1,
  updated_at: '2026-01-02T03:04:05.000Z',
};

function store(overrides: Partial<CasefileStore> = {}): CasefileStore {
  return {
    list: async () => ({ data: [summary], meta: { page: 1, page_size: 25, total: 1 } }),
    get: async (_auth, id) => (id === 12345n ? ({ id: 12345 } as never) : null),
    ...overrides,
  };
}

function appWith(deps: CasefileStore, context: AuthContext | null = auth): Express {
  const app = express();
  app.use(requestId);
  app.use((req, _res, next) => {
    if (context) req.auth = context;
    next();
  });
  app.use('/casefiles', casefileRouter(deps));
  app.use(errorHandler);
  return app;
}

describe('GET /casefiles', () => {
  it('returns the page envelope', async () => {
    const response = await request(appWith(store())).get('/casefiles');
    expect(response.status).toBe(200);
    expect(response.body.meta).toEqual({ page: 1, page_size: 25, total: 1 });
    expect(response.body.data[0].legacy_stage).toBe('INVE');
  });

  it('rejects an unknown filter instead of ignoring it', async () => {
    const response = await request(appWith(store())).get('/casefiles?roles=ADMIN');
    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('VALIDATION_FAILED');
  });

  it('rejects a page size above the maximum', async () => {
    const response = await request(appWith(store())).get('/casefiles?page_size=1000');
    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('VALIDATION_FAILED');
  });

  it('requires authentication', async () => {
    const response = await request(appWith(store(), null)).get('/casefiles');
    expect(response.status).toBe(401);
  });
});

describe('GET /casefiles/:id', () => {
  it('returns the detail', async () => {
    const response = await request(appWith(store())).get('/casefiles/12345');
    expect(response.status).toBe(200);
    expect(response.body.data.id).toBe(12345);
  });

  it('returns 404 for an id outside the caller scope', async () => {
    const response = await request(appWith(store())).get('/casefiles/999');
    expect(response.status).toBe(404);
    expect(response.body.error.code).toBe('NOT_FOUND');
  });

  it('rejects a non-numeric id with the standard envelope', async () => {
    const response = await request(appWith(store())).get('/casefiles/abc');
    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('INVALID_REQUEST');
    expect(response.body.request_id).toEqual(expect.any(String));
  });
});
