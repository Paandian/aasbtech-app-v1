import { describe, expect, it, vi } from 'vitest';

import { createAcknowledgementService } from './acknowledgement.js';

import type { AuthContext } from '../auth/context.js';
import type { PrismaClient } from '../generated/prisma/client.js';

const auth: AuthContext = {
  user_id: 5n,
  tenant_id: 1n,
  roles: ['manager'],
  permissions: ['casefile.read.all'],
  branch_ids: [],
};

describe('acknowledgement letter', () => {
  it('renders the V3 letter with the vehicle filename and the constructed reference', async () => {
    const findFirst = vi.fn().mockResolvedValue({
      id: 236982n,
      created_at: new Date('2026-10-21T03:01:00.000Z'),
      claim_no: 'VTA9020072',
      vehicle_no: 'WRM6169',
      date_of_loss: new Date('2026-09-11T00:00:00.000Z'),
      place_of_loss: 'SUBANG JAYA',
      insured_name: 'SARDAR ALI',
      received_at: new Date('2026-10-21T00:00:00.000Z'),
      insurer_assigned_at: null,
      department: { name: 'TPBI' },
      file_classification: { code: 'BI' },
      branch: { code: 'KL' },
      state: { name: 'Selangor' },
      insurer: {
        name: 'Allianz General Insurance Company (M) Berhad',
        address_line_1: 'Aras 29, Menara Allianz Sentral,',
        address_line_2: '203, Jalan Tun Sambanthan,',
        address_line_3: 'Kuala Lumpur, W.P, 50470',
      },
    });
    const prisma = { casefile: { findFirst } } as unknown as PrismaClient;

    const file = await createAcknowledgementService(prisma).build(auth, 236982n);

    expect(file.filename).toBe('WRM6169.pdf');
    expect(file.disposition).toContain('WRM6169.pdf');
    expect(file.buffer.subarray(0, 8).toString()).toBe('%PDF-1.3');
    expect((file.buffer.toString('latin1').match(/\/Type\s*\/Page\b/g) ?? []).length).toBeGreaterThanOrEqual(1);
    expect(findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ id: 236982n, tenant_id: 1n, deleted_at: null }),
      }),
    );
  });

  it('returns 404 when the file is outside the caller scope', async () => {
    const prisma = {
      casefile: { findFirst: vi.fn().mockResolvedValue(null) },
    } as unknown as PrismaClient;
    await expect(createAcknowledgementService(prisma).build(auth, 1n)).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });
});
