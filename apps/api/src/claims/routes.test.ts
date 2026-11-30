import express, { type Express } from 'express';
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';

import { errorHandler } from '../http/error-handler.js';
import { requestId } from '../http/request-id.js';

import { claimRouter } from './routes.js';

import type { AuthContext } from '../auth/context.js';
import type { DocumentStorage } from '../storage/storage.js';
import type { ClaimCommandService } from './commands.js';
import type { ClaimStore } from './store.js';

const auth: AuthContext = {
  user_id: 5n,
  tenant_id: 1n,
  roles: ['adjuster'],
  permissions: ['claim.read.own', 'claim.submit'],
  branch_ids: [],
};

const emptyCounts = {
  total: 0,
  active: 0,
  current: 0,
  draft: 0,
  pending_manager: 0,
  pending_payroll_clerk: 0,
  pending_payroll_manager: 0,
  queried: 0,
  rejected: 0,
  paid: 0,
  pending: 0,
  transferred: 0,
  minimum_amount: '20000.00',
  allow_manual_group: false,
};

function store(): ClaimStore {
  return {
    list: async () => ({ data: [], meta: { page: 1, page_size: 20, total: 0 }, counts: emptyCounts }),
    get: async (_auth, id) => (id === 1n ? ({ id: 1 } as never) : null),
    lookupCasefile: async (_auth, id) =>
      id === 192938n
        ? ({
            casefile_id: 192938,
            casefile_reference: 'AA/TPBI/MISC/192938/26/KL',
            claim_type: 'TPBI/MISC',
            file_no: '192938',
            vehicle_no: 'TEST 1',
            insurer_name: 'Test Insurer',
            invoice_no: 'INV-1',
            invoice_amount: '500.00',
            adj_fees: '300.00',
            place_of_loss: 'Kuala Lumpur',
            existing_group_id: null,
            existing_month: null,
          } as never)
        : null,
    transitions: async () => [],
    attachmentContext: async () => null,
    attachmentForDownload: async () => null,
    tenantName: async () => 'Test Tenant',
    bookkeeping: async () => ({
      data: [],
      totals: { claim_total: '0.00', paid_total: '0.00', outstanding_total: '0.00' },
      meta: { page: 1, page_size: 20, total: 0 },
    }),
    adjusters: async () => [{ id: 5, name: 'Adjuster' }],
  };
}

const storage: DocumentStorage = {
  read: async () => null,
  write: async () => undefined,
  delete: async () => undefined,
  describe: () => 'test',
};

function commands(): ClaimCommandService {
  return {
    create: async () => ({ id: 1, adjuster_id: 5, month: '2026-11', status: 'DRAFT', row_version: 1 }),
    purgeHistory: async () => ({ before: '2026-07', groups: 2 }),
    activate: async (_auth, id) => ({ id: Number(id), row_version: 2 }),
    transition: async (_auth, id) => ({ id: Number(id), status: 'MANAGER_REVIEW', row_version: 2 }),
    updateSectionA: async (_auth, id) => ({ id: Number(id), row_version: 2 }),
    replaceSectionBFull: async (_auth, id) => ({ id: Number(id), row_version: 2 }),
    replaceSectionCFull: async (_auth, id) => ({ id: Number(id), row_version: 2 }),
    replaceSectionB: async (_auth, id) => ({ id: Number(id), row_version: 2 }),
    replaceSectionC: async (_auth, id) => ({ id: Number(id), row_version: 2 }),
    addNote: async () => ({
      id: 1,
      user_id: 5,
      user_name: 'Adjuster',
      body: 'note',
      created_at: '2026-11-28T00:00:00.000Z',
    }),
    addMessage: async () => ({ id: 1 }) as never,
    setHold: async (_auth, id) => ({ id: Number(id), row_version: 2 }),
    releaseHold: async (_auth, id) => ({ id: Number(id), row_version: 2 }),
    transferLines: async (_auth, id) => ({
      source_group_id: Number(id),
      target_group_id: 2,
      moved: 1,
      source_status: 'TRANSFERRED',
      source_row_version: 2,
      target_row_version: 2,
    }),
    recordReceipt: async () => ({ id: 1 }) as never,
    cancelReceipt: async () => ({ id: 1 }) as never,
    addAttachment: async () => ({ id: 1 }) as never,
    deleteAttachment: async () => undefined,
  };
}

function appWith(context: AuthContext | null = auth): Express {
  const app = express();
  app.use(requestId);
  app.use(express.json());
  app.use((req, _res, next) => {
    if (context) req.auth = context;
    next();
  });
  app.use('/claims', claimRouter(store(), commands(), storage));
  app.use(errorHandler);
  return app;
}

describe('GET /claims', () => {
  it('returns the list envelope with counts', async () => {
    const response = await request(appWith()).get('/claims');
    expect(response.status).toBe(200);
    expect(response.body.meta).toEqual({ page: 1, page_size: 20, total: 0 });
    expect(response.body.counts.total).toBe(0);
  });

  it('rejects an unknown status and an unknown filter', async () => {
    const badStatus = await request(appWith()).get('/claims?status=NOT_A_STATUS');
    expect(badStatus.status).toBe(400);

    const unknown = await request(appWith()).get('/claims?roles=manager');
    expect(unknown.status).toBe(400);
    expect(unknown.body.error.code).toBe('VALIDATION_FAILED');
  });

  it('lists the adjuster picker', async () => {
    const response = await request(appWith()).get('/claims/adjusters');
    expect(response.status).toBe(200);
    expect(response.body.data).toEqual([{ id: 5, name: 'Adjuster' }]);
  });

  it('looks up a casefile for Section B', async () => {
    const response = await request(appWith()).get('/claims/casefile/192938');
    expect(response.status).toBe(200);
    expect(response.body.data.casefile_reference).toContain('192938');

    const missing = await request(appWith()).get('/claims/casefile/999');
    expect(missing.status).toBe(404);
  });
});

describe('claim detail and mutations', () => {
  it('turns a missing group into 404 and a bad id into 400', async () => {
    const missing = await request(appWith()).get('/claims/999');
    expect(missing.status).toBe(404);

    const bad = await request(appWith()).get('/claims/0');
    expect(bad.status).toBe(400);
  });

  it('requires claim.submit to create a group', async () => {
    const response = await request(appWith({ ...auth, permissions: ['claim.read.own'] }))
      .post('/claims')
      .send({ month: '2026-11' });
    expect(response.status).toBe(403);
    expect(response.body.error.code).toBe('FORBIDDEN');
  });

  it('rejects a transition without expected_version', async () => {
    const response = await request(appWith()).post('/claims/1/transitions').send({ status: 'MANAGER_REVIEW' });
    expect(response.status).toBe(400);
  });

  it('applies a transition for the owning adjuster', async () => {
    const response = await request(appWith())
      .post('/claims/1/transitions')
      .send({ status: 'MANAGER_REVIEW', expected_version: 1 });
    expect(response.status).toBe(200);
    expect(response.body.data.status).toBe('MANAGER_REVIEW');
  });

  it('rejects an empty section row', async () => {
    const response = await request(appWith())
      .put('/claims/1/section-b')
      .send({ rows: [{ amount: '10.00' }] });
    expect(response.status).toBe(400);
  });

  it('requires claim.pay to record or cancel a receipt', async () => {
    const recorded = await request(appWith())
      .post('/claims/1/receipts')
      .send({ receipt_no: 'RCP-1', amount: '10.00', paid_at: '2026-11-28T00:00:00.000Z' });
    expect(recorded.status).toBe(403);

    const cancelled = await request(appWith()).post('/claims/1/receipts/2/cancel').send({ cancel_reason: 'Duplicate' });
    expect(cancelled.status).toBe(403);
  });

  it('adds a note for a reader', async () => {
    const response = await request(appWith()).post('/claims/1/notes').send({ body: 'Please check.' });
    expect(response.status).toBe(201);
    expect(response.body.data.body).toBe('note');
  });

  it('requires the admin override to activate a PRE-DRAFT group', async () => {
    const response = await request(appWith()).post('/claims/1/activate');
    expect(response.status).toBe(403);

    const allowed = await request(
      appWith({ ...auth, roles: ['admin'], permissions: ['claim.read.all', 'claim.admin.override'] }),
    ).post('/claims/1/activate');
    expect(allowed.status).toBe(200);
  });

  it('rejects an incomplete Section A correction', async () => {
    const response = await request(appWith())
      .put('/claims/1/section-a')
      .send({ rows: [{ line_id: 1 }] });
    expect(response.status).toBe(400);
  });

  it('rejects a Section B row without the eight components', async () => {
    const response = await request(appWith())
      .put('/claims/1/section-b/full')
      .send({ rows: [{ casefile_id: 192938 }] });
    expect(response.status).toBe(400);
  });

  it('accepts a Section C dynamic row', async () => {
    const response = await request(appWith())
      .put('/claims/1/section-c/full')
      .send({ rows: [{ line_type: 'HANDPHONE', label: 'Phone bill', amount: '50.00' }] });
    expect(response.status).toBe(200);
  });

  it('requires the admin override and DELETE confirmation to purge history', async () => {
    const refused = await request(appWith())
      .post('/claims/history/purge')
      .send({ before: '2026-07', confirm: 'DELETE' });
    expect(refused.status).toBe(403);

    const admin = {
      ...auth,
      roles: ['admin'] as AuthContext['roles'],
      permissions: ['claim.read.all', 'claim.admin.override'] as AuthContext['permissions'],
    };
    const badConfirm = await request(appWith(admin))
      .post('/claims/history/purge')
      .send({ before: '2026-07', confirm: 'delete' });
    expect(badConfirm.status).toBe(400);

    const response = await request(appWith(admin))
      .post('/claims/history/purge')
      .send({ before: '2026-07', confirm: 'DELETE' });
    expect(response.status).toBe(200);
    expect(response.body.data.groups).toBe(2);
  });
});

describe('POST /claims/:id/attachments', () => {
  it('writes the bytes through the shared storage and records the metadata', async () => {
    const write = vi.fn().mockResolvedValue(undefined);
    const addAttachment = vi.fn().mockResolvedValue({ id: 9 });

    const app = express();
    app.use(requestId);
    app.use(express.json());
    app.use((req, _res, next) => {
      req.auth = { ...auth, permissions: ['claim.read.own', 'claim.submit', 'document.upload'] };
      next();
    });
    app.use(
      '/claims',
      claimRouter(
        { ...store(), attachmentContext: async () => ({ status: 'DRAFT', adjuster_id: 5n }) },
        { ...commands(), addAttachment },
        { ...storage, write },
      ),
    );
    app.use(errorHandler);

    const response = await request(app)
      .post('/claims/1/attachments')
      .field('kind', 'CLAIM_DOC')
      .field('category', 'Claim proof/receipt')
      .attach('file', Buffer.from('%PDF-1.4'), { filename: 'proof.pdf', contentType: 'application/pdf' });

    expect(response.status).toBe(201);
    expect(write).toHaveBeenCalledWith(expect.stringMatching(/^claims\/1\/[a-f0-9]{64}$/), expect.any(Buffer));
    expect(addAttachment).toHaveBeenCalledWith(
      expect.objectContaining({ user_id: 5n }),
      1n,
      expect.objectContaining({
        kind: 'CLAIM_DOC',
        category: 'Claim proof/receipt',
        original_name: 'proof.pdf',
        mime_type: 'application/pdf',
        size_bytes: 8,
      }),
      expect.anything(),
    );
  });
});
