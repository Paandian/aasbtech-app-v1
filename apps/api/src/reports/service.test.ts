import { describe, expect, it } from 'vitest';

import { createReportService } from './service.js';

import type { PrismaClient } from '../generated/prisma/client.js';

describe('report catalogue', () => {
  it('exposes all 17 V3 compliance reports', () => {
    const service = createReportService({} as PrismaClient);
    expect(service.catalogue().data).toHaveLength(17);
    expect(service.catalogue().data.map((item) => item.code)).toContain('received-month-insurer');
  });
});
