import { FRAUD_STATUS_LABELS } from '@aasb/contracts';
import express, { type Express } from 'express';
import request from 'supertest';
import { describe, expect, it } from 'vitest';

import { errorHandler } from '../http/error-handler.js';
import { requestId } from '../http/request-id.js';

import { casefileRouter } from './routes.js';

import type { AuthContext } from '../auth/context.js';
import type { AcknowledgementService } from './acknowledgement.js';
import type { CasefileActivityService } from './activity.js';
import type { CasefileBulkService } from './bulk.js';
import type { CasefileCommentService } from './comments.js';
import type { CasefileCreateService } from './create.js';
import type { CasefileFraudService } from './fraud.js';
import type { CasefileNricService } from './nric.js';
import type { CasefileStore } from './store.js';
import type { CasefileTransferService } from './transfers.js';
import type { TransitionService } from './transitions.js';
import type { CasefileActivity, CasefileComment, CasefileSummary } from '@aasb/contracts';

const auth: AuthContext = {
  user_id: 5n,
  tenant_id: 1n,
  roles: ['manager'],
  permissions: ['casefile.read.all', 'casefile.nric.read'],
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
  days_open: 12,
  tat_alert_days: 30,
  tat_max_days: 45,
  tat_state: 'ok',
  is_flagged: false,
  fraud_status: 'GENUINE',
  row_version: 1,
  updated_at: '2026-01-02T03:04:05.000Z',
};

function store(overrides: Partial<CasefileStore> = {}): CasefileStore {
  return {
    list: async () => ({ data: [summary], meta: { page: 1, page_size: 25, total: 1 } }),
    search: async () => ({ data: [summary], meta: { page: 1, page_size: 25, total: 1 } }),
    searchDetail: async (_auth, id) =>
      id === 12345n ? ({ id: 12345, created_by_name: 'Manager', final_reports: [] } as never) : null,
    searchExportXlsx: async () => Buffer.from('xlsx-bytes'),
    stats: async () => ({
      active: 1,
      archived: 0,
      tat_due_today: 0,
      new_pending: 0,
      tat_alert: 0,
      tat_overdue: 0,
      tat_total: 0,
    }),
    tatAttention: async () => ({ alert: [], overdue: [] }),
    myTasks: async () => ({ data: [summary], meta: { page: 1, page_size: 25, total: 1 } }),
    listing: async () => ({ group_by: 'branch', groups: [] }),
    exportCsv: async () => 'Reference\r\nAA/TPBI/BI/12345/26/KL',
    get: async (_auth, id) => (id === 12345n ? ({ id: 12345 } as never) : null),
    ...overrides,
  };
}

const comment: CasefileComment = {
  id: 1,
  user_id: 5,
  user_name: 'Manager',
  body: 'Please check the police report.',
  created_at: '2026-01-02T03:04:05.000Z',
  edited_at: null,
};

const activityEvent: CasefileActivity = {
  id: 1,
  event_code: 'APPROVED',
  phase_from: 'APPROVAL',
  phase_to: 'FORMATTING',
  state_from: 'IN_PROGRESS',
  state_to: 'UNASSIGNED',
  actor_user_id: 5,
  actor_name: 'Manager',
  source: 'API',
  payload: null,
  occurred_at: '2026-01-02T03:04:05.000Z',
};

function appWith(deps: CasefileStore, context: AuthContext | null = auth): Express {
  const transitions: TransitionService = {
    available: async () => [
      {
        action: 'APPROVE_REPORT',
        to_phase: 'FORMATTING',
        to_state: 'UNASSIGNED',
        requires_comment: false,
        requires_assignee_role: null,
        requires_assignee: false,
        assigns_role: null,
      },
    ],
    apply: async (_auth, id) => ({
      data: {
        casefile: { id: Number(id), phase: 'FORMATTING', work_state: 'UNASSIGNED', row_version: 2 },
        event: { id: 1, event_code: 'APPROVED', occurred_at: '2026-01-02T03:04:05.000Z' },
      },
    }),
  };

  const app = express();
  app.use(requestId);
  app.use(express.json());
  app.use((req, _res, next) => {
    if (context) req.auth = context;
    next();
  });
  const comments: CasefileCommentService = {
    list: async () => [comment],
    create: async () => comment,
    remove: async () => undefined,
  };
  const activity: CasefileActivityService = { list: async () => [activityEvent] };
  const creation: CasefileCreateService = {
    create: async () => ({ id: 12345, reference: 'AA/TPBI/BI/12345/26/KL' }),
  };
  const transfers: CasefileTransferService = {
    transfer: async (_auth, id) => ({ id: Number(id), row_version: 4 }),
  };
  const nric: CasefileNricService = {
    reveal: async (_auth, _id, field) => ({ field, value: field === 'insured' ? '900101-01-1234' : null }),
  };
  const acknowledgement: AcknowledgementService = {
    build: async () => ({
      buffer: Buffer.from('%PDF-1.3 acknowledgement'),
      filename: 'ABC123.pdf',
      disposition: 'attachment; filename="ABC123.pdf"',
    }),
  };
  const fraud: CasefileFraudService = {
    change: async (_auth, id, input) => ({
      id: Number(id),
      fraud_status: input.status,
      fraud_status_label: FRAUD_STATUS_LABELS[input.status],
      row_version: 2,
    }),
  };
  const bulk: CasefileBulkService = {
    accept: async (_auth, input) => ({ results: input.ids.map((id) => ({ id, ok: true })) }),
  };

  app.use(
    '/casefiles',
    casefileRouter(
      deps,
      transitions,
      { update: async (_auth, id) => ({ id: Number(id), row_version: 2 }) },
      comments,
      activity,
      creation,
      transfers,
      nric,
      acknowledgement,
      fraud,
      bulk,
    ),
  );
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

  it('accepts numeric filters as query strings', async () => {
    const response = await request(appWith(store())).get(
      '/casefiles?branch_id=7&department_id=1&file_classification_id=2&insurer_id=9',
    );
    expect(response.status).toBe(200);
  });

  it('rejects a non-positive id filter', async () => {
    const response = await request(appWith(store())).get('/casefiles?branch_id=0');
    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('VALIDATION_FAILED');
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

describe('GET /casefiles/stats', () => {
  it('returns the four queue signals in one payload', async () => {
    const response = await request(appWith(store())).get('/casefiles/stats');
    expect(response.status).toBe(200);
    expect(response.body.data).toEqual({
      active: 1,
      archived: 0,
      tat_due_today: 0,
      new_pending: 0,
      tat_alert: 0,
      tat_overdue: 0,
      tat_total: 0,
    });
  });

  it('requires authentication', async () => {
    const response = await request(appWith(store(), null)).get('/casefiles/stats');
    expect(response.status).toBe(401);
  });
});

describe('GET /casefiles/tat-attention', () => {
  it('returns the bounded alert and overdue rows', async () => {
    const response = await request(
      appWith(
        store({
          tatAttention: async () => ({ alert: [summary], overdue: [summary] }),
        }),
      ),
    ).get('/casefiles/tat-attention');
    expect(response.status).toBe(200);
    expect(response.body.data.alert).toHaveLength(1);
    expect(response.body.data.overdue).toHaveLength(1);
  });
});

describe('GET /casefiles/my-tasks', () => {
  it('returns the caller personal queue', async () => {
    const response = await request(appWith(store())).get('/casefiles/my-tasks');
    expect(response.status).toBe(200);
    expect(response.body.meta.total).toBe(1);
  });
});

describe('GET /casefiles/listing', () => {
  it('returns the grouped counts', async () => {
    const response = await request(appWith(store())).get('/casefiles/listing?group_by=branch');
    expect(response.status).toBe(200);
    expect(response.body.data.group_by).toBe('branch');
  });

  it('rejects an unknown grouping', async () => {
    const response = await request(appWith(store())).get('/casefiles/listing?group_by=insurer');
    expect(response.status).toBe(400);
  });
});

describe('POST /casefiles/bulk-accept', () => {
  it('returns a result per selected file', async () => {
    const response = await request(appWith(store()))
      .post('/casefiles/bulk-accept')
      .send({ ids: [12345] });
    expect(response.status).toBe(200);
    expect(response.body.data.results).toEqual([{ id: 12345, ok: true }]);
  });
});

describe('GET /casefiles/export', () => {
  it('returns a CSV attachment', async () => {
    const response = await request(appWith(store())).get('/casefiles/export?adjuster=A.%20Adjuster');
    expect(response.status).toBe(200);
    expect(response.headers['content-type']).toContain('text/csv');
    expect(response.headers['content-disposition']).toContain('attachment');
    expect(response.text).toContain('AA/TPBI/BI/12345/26/KL');
  });

  it('rejects an unknown export filter', async () => {
    const response = await request(appWith(store())).get('/casefiles/export?roles=ADMIN');
    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('VALIDATION_FAILED');
  });
});

describe('GET /casefiles/search', () => {
  it('returns the tenant-wide Detail-Search page', async () => {
    const response = await request(appWith(store())).get('/casefiles/search?sort=tat');
    expect(response.status).toBe(200);
    expect(response.body.data[0].reference).toBe('AA/TPBI/BI/12345/26/KL');
  });

  it('returns search detail with final reports', async () => {
    const response = await request(appWith(store())).get('/casefiles/search/12345');
    expect(response.status).toBe(200);
    expect(response.body.data.final_reports).toEqual([]);
  });

  it('exports the tenant-wide filtered set', async () => {
    const response = await request(appWith(store())).get('/casefiles/search/export?sort=tat');
    expect(response.status).toBe(200);
    expect(response.headers['content-type']).toContain('spreadsheetml.sheet');
  });
});

describe('GET /casefiles/:id/transitions', () => {
  it('lists the actions available to this caller', async () => {
    const response = await request(appWith(store())).get('/casefiles/12345/transitions');
    expect(response.status).toBe(200);
    expect(response.body.data[0].action).toBe('APPROVE_REPORT');
  });
});

describe('POST /casefiles/:id/transitions', () => {
  it('requires an Idempotency-Key', async () => {
    const response = await request(appWith(store()))
      .post('/casefiles/12345/transitions')
      .send({ action: 'APPROVE_REPORT' });
    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('INVALID_REQUEST');
  });

  it('applies the transition and returns the new position', async () => {
    const response = await request(appWith(store()))
      .post('/casefiles/12345/transitions')
      .set('idempotency-key', 'key-1234567890')
      .send({ action: 'APPROVE_REPORT', expected_version: 1 });

    expect(response.status).toBe(200);
    expect(response.body.data.casefile.phase).toBe('FORMATTING');
    expect(response.body.data.event.event_code).toBe('APPROVED');
  });

  it('rejects an unknown action with the validation envelope', async () => {
    const response = await request(appWith(store()))
      .post('/casefiles/12345/transitions')
      .set('idempotency-key', 'key-1234567890')
      .send({ action: 'TELEPORT' });
    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('VALIDATION_FAILED');
  });
});

describe('PATCH /casefiles/:id', () => {
  it('saves fields and returns the new row version', async () => {
    const response = await request(appWith(store()))
      .patch('/casefiles/12345')
      .send({ insured_name: 'New Name', expected_version: 1 });
    expect(response.status).toBe(200);
    expect(response.body.data).toEqual({ id: 12345, row_version: 2 });
  });

  it('requires expected_version, so edits cannot silently overwrite each other', async () => {
    const response = await request(appWith(store())).patch('/casefiles/12345').send({ insured_name: 'New Name' });
    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('VALIDATION_FAILED');
  });

  it('rejects an attempt to patch the workflow position', async () => {
    const response = await request(appWith(store()))
      .patch('/casefiles/12345')
      .send({ phase: 'CLOSED', expected_version: 1 });
    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('VALIDATION_FAILED');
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

describe('GET /casefiles/:id/activity', () => {
  it('returns the event feed with the actor name', async () => {
    const response = await request(appWith(store())).get('/casefiles/12345/activity?limit=5');
    expect(response.status).toBe(200);
    expect(response.body.data[0].event_code).toBe('APPROVED');
    expect(response.body.data[0].actor_name).toBe('Manager');
  });

  it('rejects a limit above 100', async () => {
    const response = await request(appWith(store())).get('/casefiles/12345/activity?limit=101');
    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('VALIDATION_FAILED');
  });

  it('requires authentication', async () => {
    const response = await request(appWith(store(), null)).get('/casefiles/12345/activity');
    expect(response.status).toBe(401);
  });
});

describe('casefile creation', () => {
  const valid = {
    department_id: 1,
    insurer_id: 2,
    claim_no: 'CLM-2026-001',
    date_of_assignment: '2026-11-27',
    date_of_loss: '2026-11-20',
    insurer_comment: 'Please investigate.',
  };

  it('creates a file and returns its reference', async () => {
    const response = await request(appWith(store())).post('/casefiles').send(valid);
    expect(response.status).toBe(201);
    expect(response.body.data).toEqual({ id: 12345, reference: 'AA/TPBI/BI/12345/26/KL' });
  });

  it('rejects a create without the required V3 fields', async () => {
    const response = await request(appWith(store()))
      .post('/casefiles')
      .send({ department_id: 1, insurer_id: 2, claim_no: 'CLM-2026-001' });
    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('VALIDATION_FAILED');
  });

  it('rejects an unknown field rather than ignoring it', async () => {
    const response = await request(appWith(store()))
      .post('/casefiles')
      .send({ ...valid, phase: 'CLOSED' });
    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('VALIDATION_FAILED');
  });
});

describe('casefile transfers', () => {
  it('transfers an adjuster without a workflow action', async () => {
    const response = await request(appWith(store()))
      .post('/casefiles/12345/transfers')
      .send({ role: 'ADJUSTER', assignee_user_id: 9, expected_version: 3 });
    expect(response.status).toBe(200);
    expect(response.body.data).toEqual({ id: 12345, row_version: 4 });
  });

  it('refuses a branch transfer role', async () => {
    const response = await request(appWith(store()))
      .post('/casefiles/12345/transfers')
      .send({ role: 'BRANCH', assignee_user_id: 9, expected_version: 3 });
    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('VALIDATION_FAILED');
  });
});

describe('casefile comments', () => {
  it('lists the thread', async () => {
    const response = await request(appWith(store())).get('/casefiles/12345/comments');
    expect(response.status).toBe(200);
    expect(response.body.data[0].body).toContain('police report');
  });

  it('creates a comment', async () => {
    const response = await request(appWith(store()))
      .post('/casefiles/12345/comments')
      .send({ body: 'Please check the police report.' });
    expect(response.status).toBe(201);
    expect(response.body.data.user_name).toBe('Manager');
  });

  it('rejects an empty comment', async () => {
    const response = await request(appWith(store())).post('/casefiles/12345/comments').send({ body: '   ' });
    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('VALIDATION_FAILED');
  });

  it('deletes a comment', async () => {
    const response = await request(appWith(store())).delete('/casefiles/12345/comments/1');
    expect(response.status).toBe(204);
  });
});

describe('casefile NRIC reveal', () => {
  it('returns one field and forbids caching it', async () => {
    const response = await request(appWith(store())).post('/casefiles/12345/nric/reveal').send({ field: 'insured' });
    expect(response.status).toBe(200);
    expect(response.headers['cache-control']).toBe('no-store');
    expect(response.body.data).toEqual({ field: 'insured', value: '900101-01-1234' });
  });

  it('rejects an unknown field', async () => {
    const response = await request(appWith(store())).post('/casefiles/12345/nric/reveal').send({ field: 'policy' });
    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('VALIDATION_FAILED');
  });

  it('refuses a caller without casefile.nric.read', async () => {
    const response = await request(appWith(store(), { ...auth, permissions: ['casefile.read.all'] }))
      .post('/casefiles/12345/nric/reveal')
      .send({ field: 'insured' });
    expect(response.status).toBe(403);
    expect(response.body.error.code).toBe('FORBIDDEN');
  });
});

describe('acknowledgement letter', () => {
  it('streams the vehicle-named PDF', async () => {
    const response = await request(appWith(store())).get('/casefiles/12345/acknowledgement.pdf');
    expect(response.status).toBe(200);
    expect(response.headers['content-type']).toContain('application/pdf');
    expect(response.headers['content-disposition']).toContain('ABC123.pdf');
    expect(response.headers['cache-control']).toBe('no-store');
  });
});

describe('case status', () => {
  const fraudAuth: AuthContext = {
    ...auth,
    permissions: ['casefile.read.all', 'casefile.fraud.flag'],
  };

  it('changes the tri-state with a remark', async () => {
    const response = await request(appWith(store(), fraudAuth))
      .patch('/casefiles/12345/fraud-status')
      .send({ status: 'SUSPECTED_FRAUD', remark: 'Invoice looks altered', expected_version: 1 });

    expect(response.status).toBe(200);
    expect(response.body.data).toMatchObject({
      id: 12345,
      fraud_status: 'SUSPECTED_FRAUD',
      fraud_status_label: 'Suspected Fraud',
      row_version: 2,
    });
  });

  it('requires a non-empty remark', async () => {
    const response = await request(appWith(store(), fraudAuth))
      .patch('/casefiles/12345/fraud-status')
      .send({ status: 'FRAUD', remark: '   ', expected_version: 1 });
    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('VALIDATION_FAILED');
  });

  it('refuses a caller without casefile.fraud.flag', async () => {
    const response = await request(appWith(store()))
      .patch('/casefiles/12345/fraud-status')
      .send({ status: 'FRAUD', remark: 'Confirmed fraud', expected_version: 1 });
    expect(response.status).toBe(403);
    expect(response.body.error.code).toBe('FORBIDDEN');
  });
});
