import { describe, expect, it, vi } from 'vitest';

import { hashPassword } from './password.js';
import { hashRefreshToken } from './refresh-token.js';
import { createAuthService } from './service.js';

import type { PrismaClient } from '../generated/prisma/client.js';
import type { RequestContext } from './service.js';
import type { AuthSettings } from './settings.js';
import type { Logger } from 'pino';

const NOW = new Date('2026-11-24T09:00:00Z');
const context: RequestContext = { ip: '127.0.0.1', user_agent: 'vitest' };

const settings: AuthSettings = {
  jwtSecret: 'unit-test-secret-value-that-is-at-least-32-characters',
  issuer: 'aasb-v4',
  audience: 'aasb-api',
  accessTtlSeconds: 900,
  refreshTtlDays: 7,
  refreshCookieName: 'aasb_refresh',
  refreshCookiePath: '/api/v1/auth',
  secureCookies: false,
};

const logger = { warn: vi.fn(), error: vi.fn(), info: vi.fn() } as unknown as Logger;

type RoleRow = { role: { code: string; role_permissions: Array<{ permission: { code: string } }> } };

type FakeUser = {
  id: bigint;
  tenant_id: bigint;
  username: string;
  full_name: string;
  password_hash: string;
  is_active: boolean;
  mfa_enabled: boolean;
  locked_until: Date | null;
  failed_attempts: number;
  last_seen_at: Date | null;
  deleted_at: Date | null;
  user_roles: RoleRow[];
};

type FakeToken = {
  id: bigint;
  user_id: bigint;
  token_hash: string;
  family_id: string;
  expires_at: Date;
  revoked_at: Date | null;
  replaced_by_id: bigint | null;
  user_agent: string | null;
  ip: string | null;
};

async function makeUser(overrides: Partial<FakeUser> = {}): Promise<FakeUser> {
  return {
    id: 7n,
    tenant_id: 1n,
    username: 'manager',
    full_name: 'Manager',
    password_hash: await hashPassword('correct-password'),
    is_active: true,
    mfa_enabled: false,
    locked_until: null,
    failed_attempts: 0,
    last_seen_at: null,
    deleted_at: null,
    user_roles: [
      {
        role: {
          code: 'manager',
          role_permissions: [
            { permission: { code: 'casefile.create' } },
            { permission: { code: 'casefile.read.all' } },
          ],
        },
      },
    ],
    ...overrides,
  };
}

function makeToken(userId: bigint, plain: string, overrides: Partial<FakeToken> = {}): FakeToken {
  return {
    id: 1n,
    user_id: userId,
    token_hash: hashRefreshToken(plain),
    family_id: 'family-1',
    expires_at: new Date(NOW.getTime() + 60 * 60 * 1000),
    revoked_at: null,
    replaced_by_id: null,
    user_agent: null,
    ip: null,
    ...overrides,
  };
}

/** Only the queries the service makes. A real database would add nothing these rules depend on. */
function makeFake(user: FakeUser | null, initialTokens: FakeToken[] = []) {
  const tokens = [...initialTokens];
  const audits: Array<Record<string, unknown>> = [];
  let nextId = tokens.reduce((max, token) => (token.id > max ? token.id : max), 0n) + 1n;

  const prisma = {
    user: {
      findFirst: vi.fn(async () => user),
      update: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        if (!user) throw new Error('no user');
        const failed = data['failed_attempts'];
        if (failed && typeof failed === 'object' && 'increment' in failed) {
          user.failed_attempts += Number((failed as { increment: number }).increment);
        } else if (typeof failed === 'number') {
          user.failed_attempts = failed;
        }
        if ('locked_until' in data) user.locked_until = data['locked_until'] as Date | null;
        if (data['last_seen_at'] instanceof Date) user.last_seen_at = data['last_seen_at'];
        return { failed_attempts: user.failed_attempts };
      }),
    },
    refreshToken: {
      findUnique: vi.fn(async ({ where }: { where: { token_hash: string } }) => {
        const row = tokens.find((token) => token.token_hash === where.token_hash);
        if (!row || !user) return null;
        return { ...row, user: { tenant_id: user.tenant_id, is_active: user.is_active, deleted_at: user.deleted_at } };
      }),
      create: vi.fn(async ({ data }: { data: Omit<FakeToken, 'id' | 'revoked_at' | 'replaced_by_id'> }) => {
        const row: FakeToken = { id: nextId, revoked_at: null, replaced_by_id: null, ...data };
        nextId += 1n;
        tokens.push(row);
        return row;
      }),
      update: vi.fn(async ({ where, data }: { where: { id: bigint }; data: Partial<FakeToken> }) => {
        const row = tokens.find((token) => token.id === where.id);
        if (!row) throw new Error('token not found');
        Object.assign(row, data);
        return row;
      }),
      updateMany: vi.fn(
        async ({
          where,
          data,
        }: {
          where: { family_id?: string; revoked_at?: Date | null; id?: bigint };
          data: Partial<FakeToken>;
        }) => {
          let count = 0;
          for (const row of tokens) {
            if (where.family_id !== undefined && row.family_id !== where.family_id) continue;
            if (where.revoked_at === null && row.revoked_at !== null) continue;
            if (where.id !== undefined && row.id !== where.id) continue;
            Object.assign(row, data);
            count += 1;
          }
          return { count };
        },
      ),
    },
    auditEvent: {
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        audits.push(data);
        return data;
      }),
    },
    $transaction: vi.fn(async (fn: (tx: unknown) => Promise<unknown>) => fn(prisma)),
  };

  return { prisma: prisma as unknown as PrismaClient, tokens, audits };
}

function serviceFor(user: FakeUser | null, tokens: FakeToken[] = []) {
  const fake = makeFake(user, tokens);
  const service = createAuthService({ prisma: fake.prisma, logger, settings, now: () => NOW });
  return { service, ...fake };
}

describe('sign in', () => {
  it('issues an access token, a refresh token and the session payload', async () => {
    const user = await makeUser();
    const { service, tokens, audits } = serviceFor(user);

    const result = await service.signIn({ email: 'manager@aasb.local', password: 'correct-password' }, context);

    expect(result.access_token).toEqual(expect.any(String));
    expect(result.expires_in).toBe(900);
    expect(result.refresh_token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(result.user).toEqual({
      id: 7,
      username: 'manager',
      full_name: 'Manager',
      roles: ['manager'],
      permissions: ['casefile.create', 'casefile.read.all'],
    });
    expect(tokens).toHaveLength(1);
    expect(tokens[0]?.token_hash).toBe(hashRefreshToken(result.refresh_token));
    expect(tokens[0]?.expires_at).toEqual(new Date(NOW.getTime() + 7 * 24 * 60 * 60 * 1000));
    expect(user.failed_attempts).toBe(0);
    expect(user.last_seen_at).toEqual(NOW);
    expect(audits.map((row) => row['action'])).toContain('AUTH_SIGNIN');
  });

  it('answers an unknown email like a wrong password', async () => {
    const { service, tokens } = serviceFor(null);

    await expect(service.signIn({ email: 'ghost@aasb.local', password: 'whatever' }, context)).rejects.toMatchObject({
      code: 'INVALID_CREDENTIALS',
      status: 403,
    });
    expect(tokens).toHaveLength(0);
  });

  it('counts a wrong password and audits it', async () => {
    const user = await makeUser();
    const { service, tokens, audits } = serviceFor(user);

    await expect(service.signIn({ email: 'manager@aasb.local', password: 'wrong' }, context)).rejects.toMatchObject({
      code: 'INVALID_CREDENTIALS',
    });
    expect(tokens).toHaveLength(0);
    expect(user.failed_attempts).toBe(1);
    expect(audits).toContainEqual(
      expect.objectContaining({ action: 'AUTH_FAILED', after: { reason: 'password', failed_attempts: 1 } }),
    );
  });

  it('locks the account on the fifth consecutive failure', async () => {
    const user = await makeUser({ failed_attempts: 4 });
    const { service } = serviceFor(user);

    await expect(service.signIn({ email: 'manager@aasb.local', password: 'wrong' }, context)).rejects.toMatchObject({
      code: 'INVALID_CREDENTIALS',
    });
    expect(user.failed_attempts).toBe(5);
    expect(user.locked_until).toEqual(new Date(NOW.getTime() + 15 * 60 * 1000));
  });

  it('refuses a locked account before touching the password', async () => {
    const user = await makeUser({ locked_until: new Date(NOW.getTime() + 60_000) });
    const { service } = serviceFor(user);

    await expect(
      service.signIn({ email: 'manager@aasb.local', password: 'correct-password' }, context),
    ).rejects.toMatchObject({
      code: 'RATE_LIMITED',
      status: 429,
    });
  });

  it('refuses an inactive account with the same generic answer', async () => {
    const user = await makeUser({ is_active: false });
    const { service, tokens, audits } = serviceFor(user);

    await expect(
      service.signIn({ email: 'manager@aasb.local', password: 'correct-password' }, context),
    ).rejects.toMatchObject({
      code: 'INVALID_CREDENTIALS',
    });
    expect(tokens).toHaveLength(0);
    expect(audits).toContainEqual(expect.objectContaining({ action: 'AUTH_FAILED', after: { reason: 'inactive' } }));
  });
});

describe('refresh', () => {
  it('rotates the token in place and keeps the family', async () => {
    const user = await makeUser();
    const original = makeToken(user.id, 'original-token');
    const { service, tokens } = serviceFor(user, [original]);

    const result = await service.refresh('original-token', context);

    expect(result.access_token).toEqual(expect.any(String));
    expect(result.refresh_token).not.toBe('original-token');
    expect(tokens).toHaveLength(2);

    const current = tokens.find((token) => token.id === original.id);
    expect(current?.revoked_at).toEqual(NOW);
    expect(current?.replaced_by_id).toBe(tokens[1]?.id);
    expect(tokens[1]?.family_id).toBe(original.family_id);
    expect(tokens[1]?.token_hash).toBe(hashRefreshToken(result.refresh_token));
  });

  it('revokes the whole family when a rotated token is replayed', async () => {
    const user = await makeUser();
    const replayed = makeToken(user.id, 'replayed', { revoked_at: new Date(NOW.getTime() - 1000) });
    const live = makeToken(user.id, 'live', { id: 2n });
    const { service, tokens, audits } = serviceFor(user, [replayed, live]);

    await expect(service.refresh('replayed', context)).rejects.toMatchObject({ code: 'UNAUTHENTICATED' });

    expect(tokens.every((token) => token.revoked_at !== null)).toBe(true);
    expect(audits).toContainEqual(
      expect.objectContaining({ action: 'AUTH_FAILED', after: { reason: 'refresh_reuse' } }),
    );
  });

  it('expires an old token and tells the client to sign in again', async () => {
    const user = await makeUser();
    const expired = makeToken(user.id, 'expired', { expires_at: new Date(NOW.getTime() - 1000) });
    const { service, tokens } = serviceFor(user, [expired]);

    await expect(service.refresh('expired', context)).rejects.toMatchObject({ code: 'TOKEN_EXPIRED' });
    expect(tokens[0]?.revoked_at).toEqual(NOW);
  });

  it('ends the session when the account was disabled after sign-in', async () => {
    const user = await makeUser({ is_active: false });
    const row = makeToken(user.id, 'valid');
    const { service, tokens } = serviceFor(user, [row]);

    await expect(service.refresh('valid', context)).rejects.toMatchObject({ code: 'UNAUTHENTICATED' });
    expect(tokens[0]?.revoked_at).toEqual(NOW);
    expect(tokens).toHaveLength(1);
  });

  it('rejects a missing or unknown token without writing', async () => {
    const user = await makeUser();
    const { service, tokens } = serviceFor(user);

    await expect(service.refresh(null, context)).rejects.toMatchObject({ code: 'UNAUTHENTICATED' });
    await expect(service.refresh('unknown', context)).rejects.toMatchObject({ code: 'UNAUTHENTICATED' });
    expect(tokens).toHaveLength(0);
  });
});

describe('logout', () => {
  it('revokes every token in the family and audits the event', async () => {
    const user = await makeUser();
    const first = makeToken(user.id, 'one');
    const second = makeToken(user.id, 'two', { id: 2n });
    const { service, tokens, audits } = serviceFor(user, [first, second]);

    await service.logout('one', context);

    expect(tokens.every((token) => token.revoked_at !== null)).toBe(true);
    expect(audits).toContainEqual(expect.objectContaining({ action: 'AUTH_LOGOUT' }));
  });

  it('is a no-op without a cookie or with an unknown token', async () => {
    const user = await makeUser();
    const { service, tokens, audits } = serviceFor(user);

    await expect(service.logout(null, context)).resolves.toBeUndefined();
    await expect(service.logout('unknown', context)).resolves.toBeUndefined();
    expect(tokens).toHaveLength(0);
    expect(audits).toHaveLength(0);
  });
});
