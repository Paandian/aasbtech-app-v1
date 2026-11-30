import { describe, expect, it, vi } from 'vitest';

import { createAccountProfileService } from './profile.js';

import type { AuthContext } from '../auth/context.js';
import type { PrismaClient } from '../generated/prisma/client.js';
import type { DocumentStorage } from '../storage/storage.js';
import type { Logger } from 'pino';

const auth: AuthContext = {
  user_id: 5n,
  tenant_id: 1n,
  roles: ['manager'],
  permissions: [],
  branch_ids: [],
};

function userRow(photoKey: string | null = 'profiles/5/old.png') {
  return {
    id: 5n,
    username: 'manager',
    full_name: 'A Manager',
    email: 'manager@example.test',
    phone: '0123456789',
    position: 'Manager',
    employee_id: 'E-1',
    user_code: 'U-1',
    address: 'Kuala Lumpur',
    emergency_contact_name: 'Contact',
    emergency_contact_phone: '0199999999',
    photo_key: photoKey,
    nric_enc: null,
    mfa_enabled: false,
    tat_alerts_on_login: true,
    user_roles: [{ role: { code: 'manager' } }],
    user_branches: [{ branch: { id: 2n, code: 'KL', name: 'Kuala Lumpur' } }],
    user_departments: [{ department: { id: 3n, code: 'DEPT-3', name: 'Claims' } }],
  };
}

function fakePrisma(row = userRow()) {
  const update = vi.fn(async ({ data }: { data: Record<string, unknown> }) => ({ ...row, ...data }));
  const auditCreate = vi.fn();
  const prisma = {
    user: { findFirst: vi.fn().mockResolvedValue(row), update },
    auditEvent: { create: auditCreate },
  } as unknown as PrismaClient;
  return { prisma, update, auditCreate, row };
}

function fakeStorage() {
  const write = vi.fn(async () => undefined);
  const remove = vi.fn(async () => undefined);
  const storage: DocumentStorage = {
    read: vi.fn(async () => ({
      kind: 'stream' as const,
      stream: { pipe: vi.fn() } as never,
      size: 4,
    })),
    write,
    delete: remove,
    describe: () => 'test',
  };
  return { storage, write, remove };
}

const logger = { warn: vi.fn(), error: vi.fn() } as unknown as Logger;

describe('account profile service', () => {
  it('maps the caller profile and never includes the NRIC plaintext', async () => {
    const { prisma } = fakePrisma();
    const { storage } = fakeStorage();

    const profile = await createAccountProfileService(prisma, storage, logger).get(auth);

    expect(profile).toMatchObject({
      id: 5,
      full_name: 'A Manager',
      email: 'manager@example.test',
      nric_on_file: false,
      roles: ['manager'],
      branches: [{ id: 2, code: 'KL', name: 'Kuala Lumpur' }],
      departments: [{ id: 3, name: 'Claims' }],
    });
  });

  it('updates only the self-service whitelist and audits it', async () => {
    const { prisma, update, auditCreate } = fakePrisma();
    const { storage } = fakeStorage();

    await createAccountProfileService(prisma, storage, logger).update(
      auth,
      { full_name: 'New Name', phone: null },
      { ip: '127.0.0.1', user_agent: 'test' },
    );

    expect(update).toHaveBeenCalledWith({
      where: { id: 5n },
      data: { full_name: 'New Name', phone: null },
      select: expect.any(Object),
    });
    expect(auditCreate).toHaveBeenCalledWith({
      data: expect.objectContaining({
        action: 'AUTH_PROFILE_UPDATED',
        actor_user_id: 5n,
        entity_id: 5n,
      }),
    });
  });

  it('writes the new avatar, deletes the previous bytes and audits it', async () => {
    const { prisma, update, auditCreate } = fakePrisma();
    const { storage, write, remove } = fakeStorage();

    await createAccountProfileService(prisma, storage, logger).uploadPhoto(
      auth,
      {
        originalname: 'avatar.png',
        mimetype: 'image/png',
        size: 4,
        buffer: Buffer.from('png!'),
      },
      { ip: '127.0.0.1', user_agent: 'test' },
    );

    expect(write).toHaveBeenCalledWith(expect.stringMatching(/^profiles\/5\/[a-f0-9]{64}\.png$/), Buffer.from('png!'));
    expect(remove).toHaveBeenCalledWith('profiles/5/old.png');
    expect(update).toHaveBeenCalledWith({
      where: { id: 5n },
      data: { photo_key: expect.stringMatching(/^profiles\/5\//) },
      select: expect.any(Object),
    });
    expect(auditCreate).toHaveBeenCalledWith({
      data: expect.objectContaining({ action: 'AUTH_PHOTO_CHANGED', entity_id: 5n }),
    });
  });

  it('rejects an avatar above 2 MB before writing', async () => {
    const { prisma } = fakePrisma();
    const { storage, write } = fakeStorage();

    await expect(
      createAccountProfileService(prisma, storage, logger).uploadPhoto(
        auth,
        {
          originalname: 'avatar.png',
          mimetype: 'image/png',
          size: 2 * 1024 * 1024 + 1,
          buffer: Buffer.alloc(0),
        },
        { ip: undefined, user_agent: undefined },
      ),
    ).rejects.toThrow(/2 MB or smaller/);
    expect(write).not.toHaveBeenCalled();
  });

  it('removes the avatar and its bytes', async () => {
    const { prisma, update, auditCreate } = fakePrisma();
    const { storage, remove } = fakeStorage();

    await createAccountProfileService(prisma, storage, logger).removePhoto(auth, {
      ip: undefined,
      user_agent: undefined,
    });

    expect(update).toHaveBeenCalledWith({
      where: { id: 5n },
      data: { photo_key: null },
      select: expect.any(Object),
    });
    expect(remove).toHaveBeenCalledWith('profiles/5/old.png');
    expect(auditCreate).toHaveBeenCalledWith({
      data: expect.objectContaining({ action: 'AUTH_PHOTO_REMOVED', entity_id: 5n }),
    });
  });
});
