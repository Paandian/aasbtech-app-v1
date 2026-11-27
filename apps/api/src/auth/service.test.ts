import { describe, expect, it, vi } from 'vitest';

import { createSecretBox } from '../crypto/secret-box.js';

import { generatePasswordResetToken, hashPasswordResetToken } from './password-reset-token.js';
import { hashPassword, verifyPassword } from './password.js';
import { hashRecoveryCode } from './recovery-codes.js';
import { hashRefreshToken } from './refresh-token.js';
import { createAuthService } from './service.js';
import { createTotpSecret, totpCode } from './totp.js';

import type { PrismaClient } from '../generated/prisma/client.js';
import type { Mailer } from './mailer.js';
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
  appEncryptionKey: Buffer.alloc(32, 5).toString('base64'),
  webUrl: 'http://localhost:5173',
  passwordResetTtlMinutes: 30,
};

const secretBox = createSecretBox(settings.appEncryptionKey);

const logger = { warn: vi.fn(), error: vi.fn(), info: vi.fn() } as unknown as Logger;

type RoleRow = { role: { code: string; role_permissions: Array<{ permission: { code: string } }> } };

type FakeUser = {
  id: bigint;
  tenant_id: bigint;
  username: string;
  email: string;
  full_name: string;
  tenant: {
    id: bigint;
    code: string;
    name: string;
    slug: string;
    short_name: string;
    footer_note: string | null;
    logo_url: string | null;
  };
  password_hash: string;
  password_changed_at: Date | null;
  is_active: boolean;
  mfa_enabled: boolean;
  mfa_secret_enc: string | null;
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

type FakeResetToken = {
  id: bigint;
  user_id: bigint;
  token_hash: string;
  expires_at: Date;
  used_at: Date | null;
};

type FakeRecoveryCode = {
  id: bigint;
  user_id: bigint;
  code_hash: string;
  used_at: Date | null;
};

async function makeUser(overrides: Partial<FakeUser> = {}): Promise<FakeUser> {
  return {
    id: 7n,
    tenant_id: 1n,
    username: 'manager',
    email: 'manager@aasb.local',
    full_name: 'Manager',
    tenant: {
      id: 1n,
      code: 'AASB',
      name: 'AASB Adjusters',
      slug: 'aasb',
      short_name: 'AASB',
      footer_note: 'Licensed Loss Adjusters & Investigators',
      logo_url: null,
    },
    password_hash: await hashPassword('correct-password'),
    password_changed_at: null,
    is_active: true,
    mfa_enabled: false,
    mfa_secret_enc: null,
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

function makeResetToken(userId: bigint, token: string, overrides: Partial<FakeResetToken> = {}): FakeResetToken {
  return {
    id: 1n,
    user_id: userId,
    token_hash: hashPasswordResetToken(token),
    expires_at: new Date(NOW.getTime() + 30 * 60 * 1000),
    used_at: null,
    ...overrides,
  };
}

function matchesFamily(rowFamily: string, whereFamily: unknown): boolean {
  if (whereFamily === undefined) return true;
  if (typeof whereFamily === 'string') return rowFamily === whereFamily;
  if (typeof whereFamily === 'object' && whereFamily !== null && 'not' in whereFamily) {
    return rowFamily !== (whereFamily as { not: string }).not;
  }
  return true;
}

/** Only the queries the service makes. A real database would add nothing these rules depend on. */
function makeFake(
  user: FakeUser | null,
  initialTokens: FakeToken[] = [],
  initialResetTokens: FakeResetToken[] = [],
  initialRecoveryCodes: FakeRecoveryCode[] = [],
) {
  const tokens = [...initialTokens];
  const resetTokens = [...initialResetTokens];
  const recoveryCodes = [...initialRecoveryCodes];
  const audits: Array<Record<string, unknown>> = [];
  let nextTokenId = tokens.reduce((max, token) => (token.id > max ? token.id : max), 0n) + 1n;
  let nextResetId = resetTokens.reduce((max, token) => (token.id > max ? token.id : max), 0n) + 1n;
  let nextRecoveryId = recoveryCodes.reduce((max, code) => (code.id > max ? code.id : max), 0n) + 1n;

  const prisma = {
    tenant: {
      findFirst: vi.fn(async ({ where }: { where: { slug: string } }) =>
        user && where.slug === 'aasb' ? { id: user.tenant_id } : null,
      ),
    },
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
        if (typeof data['password_hash'] === 'string') user.password_hash = data['password_hash'];
        if (data['password_changed_at'] instanceof Date) user.password_changed_at = data['password_changed_at'];
        if ('mfa_secret_enc' in data) user.mfa_secret_enc = data['mfa_secret_enc'] as string | null;
        if (typeof data['mfa_enabled'] === 'boolean') user.mfa_enabled = data['mfa_enabled'];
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
        const row: FakeToken = { id: nextTokenId, revoked_at: null, replaced_by_id: null, ...data };
        nextTokenId += 1n;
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
          where: {
            family_id?: string | { not: string };
            revoked_at?: Date | null;
            id?: bigint;
            user_id?: bigint;
            user_agent?: string;
            ip?: string;
          };
          data: Partial<FakeToken>;
        }) => {
          let count = 0;
          for (const row of tokens) {
            if (!matchesFamily(row.family_id, where.family_id)) continue;
            if (where.revoked_at === null && row.revoked_at !== null) continue;
            if (where.id !== undefined && row.id !== where.id) continue;
            if (where.user_id !== undefined && row.user_id !== where.user_id) continue;
            if (where.user_agent !== undefined && row.user_agent !== where.user_agent) continue;
            if (where.ip !== undefined && row.ip !== where.ip) continue;
            Object.assign(row, data);
            count += 1;
          }
          return { count };
        },
      ),
    },
    passwordResetToken: {
      create: vi.fn(async ({ data }: { data: Omit<FakeResetToken, 'id' | 'used_at'> }) => {
        const row: FakeResetToken = { id: nextResetId, used_at: null, ...data };
        nextResetId += 1n;
        resetTokens.push(row);
        return row;
      }),
      findUnique: vi.fn(async ({ where }: { where: { token_hash: string } }) => {
        const row = resetTokens.find((token) => token.token_hash === where.token_hash);
        if (!row || !user) return null;
        return {
          ...row,
          user: { tenant_id: user.tenant_id, password_hash: user.password_hash, deleted_at: user.deleted_at },
        };
      }),
      updateMany: vi.fn(
        async ({
          where,
          data,
        }: {
          where: { user_id?: bigint; used_at?: Date | null; id?: bigint };
          data: Partial<FakeResetToken>;
        }) => {
          let count = 0;
          for (const row of resetTokens) {
            if (where.user_id !== undefined && row.user_id !== where.user_id) continue;
            if (where.used_at === null && row.used_at !== null) continue;
            if (where.id !== undefined && row.id !== where.id) continue;
            Object.assign(row, data);
            count += 1;
          }
          return { count };
        },
      ),
    },
    mfaRecoveryCode: {
      createMany: vi.fn(async ({ data }: { data: Array<{ user_id: bigint; code_hash: string }> }) => {
        for (const row of data) {
          recoveryCodes.push({ id: nextRecoveryId, used_at: null, ...row });
          nextRecoveryId += 1n;
        }
        return { count: data.length };
      }),
      findFirst: vi.fn(
        async ({ where }: { where: { user_id: bigint; code_hash: string; used_at: null } }) =>
          recoveryCodes.find(
            (code) =>
              code.user_id === where.user_id &&
              code.code_hash === where.code_hash &&
              (where.used_at !== null || code.used_at === null),
          ) ?? null,
      ),
      update: vi.fn(async ({ where, data }: { where: { id: bigint }; data: Partial<FakeRecoveryCode> }) => {
        const row = recoveryCodes.find((code) => code.id === where.id);
        if (!row) throw new Error('recovery code not found');
        Object.assign(row, data);
        return row;
      }),
      deleteMany: vi.fn(async ({ where }: { where: { user_id: bigint } }) => {
        const kept = recoveryCodes.filter((code) => code.user_id !== where.user_id);
        const count = recoveryCodes.length - kept.length;
        recoveryCodes.length = 0;
        recoveryCodes.push(...kept);
        return { count };
      }),
    },
    auditEvent: {
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        audits.push(data);
        return data;
      }),
    },
    $transaction: vi.fn(async (arg: unknown) => {
      if (typeof arg === 'function') return (arg as (tx: unknown) => Promise<unknown>)(prisma);
      if (Array.isArray(arg)) return Promise.all(arg);
      throw new Error('unsupported transaction form');
    }),
  };

  return { prisma: prisma as unknown as PrismaClient, tokens, resetTokens, recoveryCodes, audits };
}

function serviceFor(
  user: FakeUser | null,
  tokens: FakeToken[] = [],
  resetTokens: FakeResetToken[] = [],
  recoveryCodes: FakeRecoveryCode[] = [],
) {
  const fake = makeFake(user, tokens, resetTokens, recoveryCodes);
  const mails: Array<{ to: string; link: string }> = [];
  const mailer: Mailer = {
    sendPasswordReset: vi.fn(async (to: string, link: string) => {
      mails.push({ to, link });
    }),
  };
  const service = createAuthService({ prisma: fake.prisma, logger, settings, mailer, now: () => NOW });
  return { service, ...fake, mails };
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
      tenant: {
        id: 1,
        code: 'AASB',
        name: 'AASB Adjusters',
        slug: 'aasb',
        short_name: 'AASB',
        footer_note: 'Licensed Loss Adjusters & Investigators',
        logo_url: null,
      },
    });
    expect(tokens).toHaveLength(1);
    expect(tokens[0]?.token_hash).toBe(hashRefreshToken(result.refresh_token));
    expect(tokens[0]?.expires_at).toEqual(new Date(NOW.getTime() + 7 * 24 * 60 * 60 * 1000));
    expect(user.failed_attempts).toBe(0);
    expect(user.last_seen_at).toEqual(NOW);
    expect(audits.map((row) => row['action'])).toContain('AUTH_SIGNIN');
  });

  it('scopes the account lookup to the requested workspace', async () => {
    const user = await makeUser();
    const { service } = serviceFor(user);

    const result = await service.signIn(
      { email: 'manager@aasb.local', password: 'correct-password', tenant_slug: 'aasb' },
      context,
    );

    expect(result.user.tenant.slug).toBe('aasb');
  });

  it('answers an unknown workspace without revealing whether the account exists', async () => {
    const user = await makeUser();
    const { service, tokens } = serviceFor(user);

    await expect(
      service.signIn({ email: 'manager@aasb.local', password: 'correct-password', tenant_slug: 'ghost' }, context),
    ).rejects.toMatchObject({ code: 'INVALID_CREDENTIALS', status: 403 });
    expect(tokens).toHaveLength(0);
  });

  it('replaces the previous family for the same browser and address', async () => {
    const user = await makeUser();
    const oldFamily = makeToken(user.id, 'old-family', {
      family_id: 'old-family',
      user_agent: context.user_agent ?? null,
      ip: context.ip ?? null,
    });
    const otherDevice = makeToken(user.id, 'other-device', {
      family_id: 'other-device',
      user_agent: 'another-device',
      ip: context.ip ?? null,
    });
    const { service, tokens } = serviceFor(user, [oldFamily, otherDevice]);

    await service.signIn({ email: 'manager@aasb.local', password: 'correct-password' }, context);

    expect(oldFamily.revoked_at).toEqual(NOW);
    expect(otherDevice.revoked_at).toBeNull();
    expect(tokens).toHaveLength(3);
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
    ).rejects.toMatchObject({ code: 'RATE_LIMITED', status: 429 });
  });

  it('refuses an inactive account with the same generic answer', async () => {
    const user = await makeUser({ is_active: false });
    const { service, tokens, audits } = serviceFor(user);

    await expect(
      service.signIn({ email: 'manager@aasb.local', password: 'correct-password' }, context),
    ).rejects.toMatchObject({ code: 'INVALID_CREDENTIALS' });
    expect(tokens).toHaveLength(0);
    expect(audits).toContainEqual(expect.objectContaining({ action: 'AUTH_FAILED', after: { reason: 'inactive' } }));
  });

  it('asks for a second factor before signing in a TOTP user in', async () => {
    const secret = createTotpSecret();
    const user = await makeUser({ mfa_enabled: true, mfa_secret_enc: secretBox.seal(secret, 'mfa:7') });
    const { service } = serviceFor(user);

    await expect(
      service.signIn({ email: 'manager@aasb.local', password: 'correct-password' }, context),
    ).rejects.toMatchObject({ code: 'MFA_REQUIRED', status: 401 });
  });

  it('signs in with a valid TOTP code', async () => {
    const secret = createTotpSecret();
    const user = await makeUser({ mfa_enabled: true, mfa_secret_enc: secretBox.seal(secret, 'mfa:7') });
    const { service } = serviceFor(user);

    const result = await service.signIn(
      { email: 'manager@aasb.local', password: 'correct-password', totp_code: await totpCode(secret) },
      context,
    );

    expect(result.user.id).toBe(7);
  });

  it('accepts a recovery code once and rejects it the second time', async () => {
    const secret = createTotpSecret();
    const code = 'ABCDE-FGHIJ';
    const user = await makeUser({ mfa_enabled: true, mfa_secret_enc: secretBox.seal(secret, 'mfa:7') });
    const { service, recoveryCodes } = serviceFor(
      user,
      [],
      [],
      [{ id: 1n, user_id: user.id, code_hash: hashRecoveryCode(code), used_at: null }],
    );

    await expect(
      service.signIn({ email: 'manager@aasb.local', password: 'correct-password', recovery_code: code }, context),
    ).resolves.toBeTruthy();
    expect(recoveryCodes[0]?.used_at).toEqual(NOW);

    await expect(
      service.signIn({ email: 'manager@aasb.local', password: 'correct-password', recovery_code: code }, context),
    ).rejects.toMatchObject({ code: 'INVALID_CREDENTIALS' });
  });

  it('counts a wrong second factor as a failed attempt', async () => {
    const secret = createTotpSecret();
    const user = await makeUser({ mfa_enabled: true, mfa_secret_enc: secretBox.seal(secret, 'mfa:7') });
    const { service } = serviceFor(user);

    await expect(
      service.signIn({ email: 'manager@aasb.local', password: 'correct-password', totp_code: '000000' }, context),
    ).rejects.toMatchObject({ code: 'INVALID_CREDENTIALS' });
    expect(user.failed_attempts).toBe(1);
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

describe('change password', () => {
  it('rejects the wrong current password', async () => {
    const user = await makeUser();
    const { service } = serviceFor(user);
    const before = user.password_hash;

    await expect(
      service.changePassword(user.id, { current_password: 'nope', new_password: 'brand-new-password' }, null, context),
    ).rejects.toMatchObject({ code: 'INVALID_CREDENTIALS' });
    expect(user.password_hash).toBe(before);
  });

  it('rejects a new password equal to the current one', async () => {
    const user = await makeUser();
    const { service } = serviceFor(user);

    await expect(
      service.changePassword(
        user.id,
        { current_password: 'correct-password', new_password: 'correct-password' },
        null,
        context,
      ),
    ).rejects.toMatchObject({ code: 'BUSINESS_RULE_VIOLATION' });
  });

  it('stores a new hash, keeps the current family and revokes the others', async () => {
    const user = await makeUser();
    const current = makeToken(user.id, 'current', { family_id: 'family-current' });
    const other = makeToken(user.id, 'other', { id: 2n, family_id: 'family-other' });
    const { service, tokens, audits } = serviceFor(user, [current, other]);

    await service.changePassword(
      user.id,
      { current_password: 'correct-password', new_password: 'brand-new-password' },
      'current',
      context,
    );

    await expect(verifyPassword('brand-new-password', user.password_hash)).resolves.toBe(true);
    expect(user.password_changed_at).toEqual(NOW);
    expect(tokens.find((token) => token.family_id === 'family-current')?.revoked_at).toBeNull();
    expect(tokens.find((token) => token.family_id === 'family-other')?.revoked_at).toEqual(NOW);
    expect(audits).toContainEqual(expect.objectContaining({ action: 'AUTH_PASSWORD_CHANGED' }));
  });
});

describe('password reset', () => {
  it('answers an unknown email without writing or sending', async () => {
    const { service, resetTokens, mails } = serviceFor(null);

    await expect(service.requestPasswordReset('ghost@aasb.local', context)).resolves.toBeUndefined();
    expect(resetTokens).toHaveLength(0);
    expect(mails).toHaveLength(0);
  });

  it('does not reveal an account from another workspace', async () => {
    const user = await makeUser();
    const { service, resetTokens, mails } = serviceFor(user);

    await expect(service.requestPasswordReset('manager@aasb.local', context, 'ghost')).resolves.toBeUndefined();
    expect(resetTokens).toHaveLength(0);
    expect(mails).toHaveLength(0);
  });

  it('stores a hashed token and mails one link', async () => {
    const user = await makeUser();
    const { service, resetTokens, mails } = serviceFor(user);

    await service.requestPasswordReset('manager@aasb.local', context);

    expect(resetTokens).toHaveLength(1);
    expect(mails).toHaveLength(1);
    expect(mails[0]?.to).toBe('manager@aasb.local');
    const link = mails[0]?.link ?? '';
    expect(link.startsWith('http://localhost:5173/reset?token=')).toBe(true);
    const token = decodeURIComponent(link.split('token=')[1] ?? '');
    expect(resetTokens[0]?.token_hash).toBe(hashPasswordResetToken(token));
    expect(resetTokens[0]?.token_hash).not.toBe(token);
  });

  it('consumes the token once, sets the password and revokes every session', async () => {
    const user = await makeUser();
    const token = generatePasswordResetToken();
    const reset = makeResetToken(user.id, token);
    const session = makeToken(user.id, 'session');
    const { service, resetTokens, tokens, audits } = serviceFor(user, [session], [reset]);

    await service.resetPassword({ token, new_password: 'brand-new-password' }, context);

    await expect(verifyPassword('brand-new-password', user.password_hash)).resolves.toBe(true);
    expect(resetTokens[0]?.used_at).toEqual(NOW);
    expect(tokens[0]?.revoked_at).toEqual(NOW);
    expect(audits).toContainEqual(expect.objectContaining({ action: 'AUTH_RESET' }));

    await expect(service.resetPassword({ token, new_password: 'another-password' }, context)).rejects.toMatchObject({
      code: 'INVALID_REQUEST',
    });
  });

  it('rejects an expired link', async () => {
    const user = await makeUser();
    const token = generatePasswordResetToken();
    const reset = makeResetToken(user.id, token, { expires_at: new Date(NOW.getTime() - 1000) });
    const { service } = serviceFor(user, [], [reset]);

    await expect(service.resetPassword({ token, new_password: 'brand-new-password' }, context)).rejects.toMatchObject({
      code: 'INVALID_REQUEST',
    });
  });
});

describe('two-factor enrolment', () => {
  it('stores a sealed secret and a scannable URI', async () => {
    const user = await makeUser();
    const { service } = serviceFor(user);

    const result = await service.startMfaEnrolment(user.id);

    expect(result.otpauth_url).toContain('otpauth://totp/');
    expect(user.mfa_enabled).toBe(false);
    expect(user.mfa_secret_enc).toMatch(/^v1\./);
    expect(user.mfa_secret_enc).not.toContain(result.secret);
    expect(secretBox.open(user.mfa_secret_enc ?? '', `mfa:${user.id}`)).toBe(result.secret);
  });

  it('refuses to enrol an account that already has it enabled', async () => {
    const secret = createTotpSecret();
    const user = await makeUser({ mfa_enabled: true, mfa_secret_enc: secretBox.seal(secret, 'mfa:7') });
    const { service } = serviceFor(user);

    await expect(service.startMfaEnrolment(user.id)).rejects.toMatchObject({ code: 'CONFLICT' });
  });

  it('rejects a wrong code and enables the account on the right one', async () => {
    const user = await makeUser();
    const { service, recoveryCodes, audits } = serviceFor(user);
    const { secret } = await service.startMfaEnrolment(user.id);

    await expect(service.confirmMfaEnrolment(user.id, '000000', context)).rejects.toMatchObject({
      code: 'INVALID_CREDENTIALS',
    });
    expect(user.mfa_enabled).toBe(false);

    const result = await service.confirmMfaEnrolment(user.id, await totpCode(secret), context);

    expect(user.mfa_enabled).toBe(true);
    expect(result.recovery_codes).toHaveLength(10);
    expect(recoveryCodes).toHaveLength(10);
    expect(recoveryCodes[0]?.code_hash).toBe(hashRecoveryCode(result.recovery_codes[0] ?? ''));
    expect(audits).toContainEqual(expect.objectContaining({ action: 'AUTH_MFA_ENABLED' }));
  });
});

describe('session payload', () => {
  it('returns the roles and permissions for an active user', async () => {
    const user = await makeUser();
    const { service } = serviceFor(user);

    await expect(service.getSession(user.id)).resolves.toEqual({
      id: 7,
      username: 'manager',
      full_name: 'Manager',
      roles: ['manager'],
      permissions: ['casefile.create', 'casefile.read.all'],
      tenant: {
        id: 1,
        code: 'AASB',
        name: 'AASB Adjusters',
        slug: 'aasb',
        short_name: 'AASB',
        footer_note: 'Licensed Loss Adjusters & Investigators',
        logo_url: null,
      },
    });
  });

  it('returns null when the account no longer exists or is inactive', async () => {
    const { service } = serviceFor(null);

    await expect(service.getSession(7n)).resolves.toBeNull();
  });
});
