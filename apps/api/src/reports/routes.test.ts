import express, { type Express } from 'express';
import request from 'supertest';
import { describe, expect, it } from 'vitest';

import { errorHandler } from '../http/error-handler.js';
import { requestId } from '../http/request-id.js';

import { reportRouter } from './routes.js';

import type { AuthContext } from '../auth/context.js';
import type { PrismaClient } from '../generated/prisma/client.js';
import type { ReportService } from './service.js';
import type { ReportResult } from '@aasb/contracts';

const auth: AuthContext = {
  user_id: 5n,
  tenant_id: 1n,
  roles: ['manager'],
  permissions: ['report.view', 'report.export'],
  branch_ids: [],
};

const result: ReportResult = {
  code: 'closed-files',
  title: 'Motor CLOSED FILES - NOVEMBER 2026',
  subtitle: 'Closed files by branch · All Classifications',
  definition: 'Closed files.',
  generated_at: '2026-11-30T00:00:00.000Z',
  columns: [{ key: 'branch', label: 'Branch', align: 'left' }],
  rows: [{ branch: 'Kuala Lumpur' }],
  totals: null,
  total_label: null,
  grand_total: null,
  meta: { row_count: 1 },
};

function appWith(service: Partial<ReportService> = {}, context: AuthContext | null = auth): Express {
  const defaults: ReportService = {
    catalogue: () => ({
      data: [
        {
          code: 'closed-files',
          title: '1. Closed Files by Department',
          group: 'Closure and TAT',
          definition: 'Closed files.',
          formats: ['xlsx'],
        },
      ],
    }),
    run: async () => result,
    exportXlsx: async () => ({ buffer: Buffer.from('xlsx-bytes'), filename: 'Motor_ClosedFiles_202611.xlsx' }),
  };

  const app = express();
  app.use(requestId);
  app.use(express.json());
  app.use((req, _res, next) => {
    if (context) req.auth = context;
    next();
  });
  app.use('/reports', reportRouter({ ...defaults, ...service }, {} as PrismaClient));
  app.use(errorHandler);
  return app;
}

describe('compliance report routes', () => {
  it('lists the implemented catalogue for a report reader', async () => {
    const response = await request(appWith()).get('/reports');
    expect(response.status).toBe(200);
    expect(response.body.data).toHaveLength(1);
    expect(response.body.data[0].code).toBe('closed-files');
  });

  it('runs a report with the shared filters', async () => {
    const response = await request(appWith()).get('/reports/closed-files?month=2026-11&department_id=3');
    expect(response.status).toBe(200);
    expect(response.body.title).toBe(result.title);
    expect(response.body.rows[0].branch).toBe('Kuala Lumpur');
  });

  it('downloads the V3 workbook with the report filename', async () => {
    const response = await request(appWith()).get('/reports/closed-files/export.xlsx?month=2026-11');
    expect(response.status).toBe(200);
    expect(response.headers['content-type']).toContain(
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    );
    expect(response.headers['content-disposition']).toContain('Motor_ClosedFiles_202611.xlsx');
  });

  it('rejects an unknown report code and a bad month', async () => {
    expect((await request(appWith()).get('/reports/not-a-report')).status).toBe(404);
    expect((await request(appWith()).get('/reports/closed-files?month=2026-13')).status).toBe(400);
  });

  it('requires the report permission', async () => {
    const response = await request(appWith({}, { ...auth, permissions: [] })).get('/reports');
    expect(response.status).toBe(403);
  });
});
