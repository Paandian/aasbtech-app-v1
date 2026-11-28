import { describe, expect, it, vi } from 'vitest';

import { createSecretBox } from '../crypto/secret-box.js';

import { createCasefileNricService } from './nric.js';

import type { AuthContext } from '../auth/context.js';
import type { PrismaClient } from '../generated/prisma/client.js';

const key = Buffer.alloc(32, 7).toString('base64');
const box = createSecretBox(key);

const auth: AuthContext = {
  user_id: 5n,
  tenant_id: 1n,
  roles: ['manager'],
  permissions: ['casefile.read.all', 'casefile.nric.read'],
  branch_ids: [],
};

type NricRow = {
  id: bigint;
  insured_nric_enc: string | null;
  driver_nric_enc: string | null;
  third_party_nric_enc: string | null;
};

type EventCreateArgs = {
  data: {
    tenant_id: bigint;
    casefile_id: bigint;
    event_code: string;
    actor_user_id: bigint;
    source: string;
    payload: unknown;
    correlation_id: string;
  };
};

function serviceFor(row: NricRow | null) {
  const prisma = {
    casefile: { findFirst: vi.fn(async () => row) },
    casefileEvent: { create: vi.fn(async (_args: EventCreateArgs) => ({ id: 1n })) },
  };
  return { service: createCasefileNricService(prisma as unknown as PrismaClient, key), prisma };
}

const onFile: NricRow = {
  id: 12345n,
  insured_nric_enc: box.seal('900101-01-1234', 'casefile:12345:insured'),
  driver_nric_enc: null,
  third_party_nric_enc: null,
};

describe('casefile NRIC reveal', () => {
  it('decrypts one field and audits the field, never the value', async () => {
    const { service, prisma } = serviceFor(onFile);

    await expect(service.reveal(auth, 12345n, 'insured', 'req-1')).resolves.toEqual({
      field: 'insured',
      value: '900101-01-1234',
    });

    expect(prisma.casefile.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ id: 12345n, tenant_id: 1n, deleted_at: null }) }),
    );
    const call = prisma.casefileEvent.create.mock.calls[0];
    if (!call) throw new Error('NRIC reveal did not write an audit event');
    const event = call[0];
    expect(event.data).toMatchObject({
      casefile_id: 12345n,
      event_code: 'NRIC_REVEALED',
      actor_user_id: 5n,
      source: 'API',
      payload: { field: 'insured' },
      correlation_id: 'req-1',
    });
    expect(
      JSON.stringify(event.data, (_key, value: unknown) => (typeof value === 'bigint' ? String(value) : value)),
    ).not.toContain('900101-01-1234');
  });

  it('returns null but still records the access when nothing is on file', async () => {
    const { service, prisma } = serviceFor({ ...onFile, insured_nric_enc: null });

    await expect(service.reveal(auth, 12345n, 'driver', 'req-2')).resolves.toEqual({
      field: 'driver',
      value: null,
    });
    expect(prisma.casefileEvent.create).toHaveBeenCalledTimes(1);
  });

  it('refuses a caller without casefile.nric.read', async () => {
    const { service, prisma } = serviceFor(onFile);

    await expect(
      service.reveal({ ...auth, permissions: ['casefile.read.all'] }, 12345n, 'insured', 'req-3'),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });
    expect(prisma.casefile.findFirst).not.toHaveBeenCalled();
    expect(prisma.casefileEvent.create).not.toHaveBeenCalled();
  });

  it('treats a file outside the caller scope as missing and writes no event', async () => {
    const { service, prisma } = serviceFor(null);

    await expect(service.reveal(auth, 12345n, 'insured', 'req-4')).rejects.toMatchObject({ code: 'NOT_FOUND' });
    expect(prisma.casefileEvent.create).not.toHaveBeenCalled();
  });

  it('refuses a ciphertext sealed for a different casefile', async () => {
    const { service } = serviceFor({
      ...onFile,
      insured_nric_enc: box.seal('900101-01-1234', 'casefile:999:insured'),
    });

    await expect(service.reveal(auth, 12345n, 'insured', 'req-5')).rejects.toThrow();
  });
});
