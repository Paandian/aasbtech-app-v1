import { describe, expect, it, vi } from 'vitest';

import { Prisma } from '../generated/prisma/client.js';

import { syncSectionA } from './section-a.js';

import type { PrismaClient } from '../generated/prisma/client.js';

const GROUP = { id: 2498n, tenant_id: 1n, adjuster_id: 2n, month: '2026-11' };

const file = {
  id: 192938n,
  created_at: new Date('2026-11-02T03:04:05.000Z'),
  vehicle_no: 'TEST 1',
  invoice_no: 'INV-1',
  invoice_total: new Prisma.Decimal('500.00'),
  invoice_fee_note: '300.00',
  place_of_loss: 'Kuala Lumpur',
  department: { name: 'TPBI' },
  file_classification: { code: 'MISC' },
  branch: { code: 'KL' },
  insurer: { name: 'Test Insurer' },
  claim: {
    created_at: new Date('2026-11-01T03:04:05.000Z'),
    mileage: new Prisma.Decimal('100.00'),
    additional: new Prisma.Decimal('10.00'),
    sd_stamps: new Prisma.Decimal('0.00'),
    medical_report: new Prisma.Decimal('0.00'),
    police_doc: new Prisma.Decimal('0.00'),
    jpj_doc: new Prisma.Decimal('0.00'),
    misc: new Prisma.Decimal('5.00'),
    typing: new Prisma.Decimal('0.00'),
  },
};

function fakePrisma(existing: Array<{ casefile_id: bigint | null }> = []) {
  return {
    casefile: { findMany: vi.fn(async () => [file]) },
    monthlyClaimLine: {
      findMany: vi.fn(async () => existing),
      createMany: vi.fn(async (_args: { data: Array<Record<string, unknown>> }) => ({ count: 1 })),
    },
  };
}

describe('Section A materialisation', () => {
  it('adds a line from the invoiced casefile with the eight components', async () => {
    const prisma = fakePrisma();

    const result = await syncSectionA(prisma as unknown as PrismaClient, GROUP);

    expect(result.added).toBe(1);
    const data = prisma.monthlyClaimLine.createMany.mock.calls[0]?.[0]?.data;
    expect(data?.[0]).toMatchObject({
      group_id: 2498n,
      casefile_id: 192938n,
      section: 'A',
      source: 'CASEFILE',
      amount: '115.00',
      claim_type: 'TPBI/MISC',
      file_no: '192938',
      vehicle_no: 'TEST 1',
      insurer_name: 'Test Insurer',
      invoice_no: 'INV-1',
      invoice_amount: '500.00',
      adj_fees: '300.00',
      trav_mileage: '100.00',
      additional: '10.00',
      misc: '5.00',
    });
  });

  it('does not duplicate a casefile that is already on the group', async () => {
    const prisma = fakePrisma([{ casefile_id: 192938n }]);

    const result = await syncSectionA(prisma as unknown as PrismaClient, GROUP);

    expect(result.added).toBe(0);
    expect(prisma.monthlyClaimLine.createMany).not.toHaveBeenCalled();
  });
});
