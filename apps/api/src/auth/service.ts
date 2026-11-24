import { AppError } from '../http/errors.js';

import { recordAudit } from './audit.js';
import { rolesAndPermissions } from './context.js';
import { dummyPasswordCheck, verifyPassword } from './password.js';
import { generateFamilyId, generateRefreshToken, hashRefreshToken } from './refresh-token.js';
import { createTokenService } from './tokens.js';

import type { PrismaClient } from '../generated/prisma/client.js';
import type { AuthSettings } from './settings.js';
import type { TokenVerification } from './tokens.js';
import type { SignInRequest, SessionUser } from '@aasb/contracts';
import type { Logger } from 'pino';

/** Five consecutive failures lock the account for fifteen minutes. */
export const MAX_FAILED_ATTEMPTS = 5;
export const LOCKOUT_MINUTES = 15;

export type RequestContext = {
  ip: string | undefined;
  user_agent: string | undefined;
};

export type SignInResult = {
  access_token: string;
  expires_in: number;
  /** Returned once, to be set as an httpOnly cookie. Never logged, never stored in plaintext. */
  refresh_token: string;
  user: SessionUser;
};

export type RefreshResult = {
  access_token: string;
  expires_in: number;
  refresh_token: string;
};

export type AuthService = {
  signIn(input: SignInRequest, context: RequestContext): Promise<SignInResult>;
  refresh(refreshToken: string | null, context: RequestContext): Promise<RefreshResult>;
  logout(refreshToken: string | null, context: RequestContext): Promise<void>;
  verifyAccessToken(token: string): Promise<TokenVerification | null>;
};

export type AuthServiceDeps = {
  prisma: PrismaClient;
  logger: Logger;
  settings: AuthSettings;
  now?: () => Date;
};

function addDays(from: Date, days: number): Date {
  return new Date(from.getTime() + days * 24 * 60 * 60 * 1000);
}

function addMinutes(from: Date, minutes: number): Date {
  return new Date(from.getTime() + minutes * 60 * 1000);
}

function clip(value: string | undefined, max: number): string | null {
  return value ? value.slice(0, max) : null;
}

/** One message for every sign-in failure that is about identity, so an attacker learns nothing from it. */
function invalidCredentials(): AppError {
  return new AppError('INVALID_CREDENTIALS', 'Email or password is incorrect');
}

function rateLimited(): AppError {
  return new AppError('RATE_LIMITED', 'Too many failed attempts. Try again in a few minutes.');
}

function sessionExpired(): AppError {
  return new AppError('TOKEN_EXPIRED', 'Session expired, sign in again');
}

/**
 * The whole session lifecycle. HTTP is absent from this file on purpose: the routes set cookies, this decides what is
 * allowed. That keeps every rule testable with a fake Prisma and a fake clock.
 */
export function createAuthService({ prisma, logger, settings, now = () => new Date() }: AuthServiceDeps): AuthService {
  const tokens = createTokenService(settings, now);

  async function revokeFamily(familyId: string, at: Date): Promise<void> {
    await prisma.refreshToken.updateMany({
      where: { family_id: familyId, revoked_at: null },
      data: { revoked_at: at },
    });
  }

  return {
    async signIn(input, context) {
      const at = now();

      /**
       * Single-tenant deployment: the SRS has one tenant, so an email identifies a user. A multi-tenant V4 would need a
       * tenant slug in the request before this lookup is safe.
       */
      const user = await prisma.user.findFirst({
        where: { email: input.email, deleted_at: null },
        orderBy: { id: 'asc' },
        select: {
          id: true,
          tenant_id: true,
          username: true,
          full_name: true,
          password_hash: true,
          is_active: true,
          mfa_enabled: true,
          locked_until: true,
          user_roles: {
            select: {
              role: {
                select: {
                  code: true,
                  role_permissions: { select: { permission: { select: { code: true } } } },
                },
              },
            },
          },
        },
      });

      if (!user) {
        await dummyPasswordCheck(input.password);
        logger.warn({ email: input.email, ip: context.ip }, 'sign-in failed: unknown account');
        throw invalidCredentials();
      }

      if (user.locked_until && user.locked_until > at) {
        throw rateLimited();
      }

      const passwordMatches = await verifyPassword(input.password, user.password_hash);

      if (!passwordMatches) {
        const failed = await prisma.user.update({
          where: { id: user.id },
          data: { failed_attempts: { increment: 1 } },
          select: { failed_attempts: true },
        });

        if (failed.failed_attempts >= MAX_FAILED_ATTEMPTS) {
          await prisma.user.update({
            where: { id: user.id },
            data: { locked_until: addMinutes(at, LOCKOUT_MINUTES) },
          });
        }

        await recordAudit(prisma, logger, {
          tenant_id: user.tenant_id,
          actor_user_id: user.id,
          action: 'AUTH_FAILED',
          entity_id: user.id,
          ip: context.ip,
          user_agent: context.user_agent,
          after: { reason: 'password', failed_attempts: failed.failed_attempts },
        });

        throw invalidCredentials();
      }

      // Correct password, disabled account: the caller still gets the generic answer and never learns the difference.
      if (!user.is_active) {
        await recordAudit(prisma, logger, {
          tenant_id: user.tenant_id,
          actor_user_id: user.id,
          action: 'AUTH_FAILED',
          entity_id: user.id,
          ip: context.ip,
          user_agent: context.user_agent,
          after: { reason: 'inactive' },
        });
        throw invalidCredentials();
      }

      // Enrolment and the sign-in challenge land with the TOTP increment. Until then, an account that has it enabled
      // cannot silently bypass it.
      if (user.mfa_enabled) {
        throw new AppError('BUSINESS_RULE_VIOLATION', 'Two-factor sign-in is not available yet');
      }

      const refreshToken = generateRefreshToken();

      await prisma.user.update({
        where: { id: user.id },
        data: { failed_attempts: 0, locked_until: null, last_seen_at: at },
      });

      await prisma.refreshToken.create({
        data: {
          user_id: user.id,
          token_hash: hashRefreshToken(refreshToken),
          family_id: generateFamilyId(),
          expires_at: addDays(at, settings.refreshTtlDays),
          user_agent: clip(context.user_agent, 255),
          ip: clip(context.ip, 45),
        },
      });

      await recordAudit(prisma, logger, {
        tenant_id: user.tenant_id,
        actor_user_id: user.id,
        action: 'AUTH_SIGNIN',
        entity_id: user.id,
        ip: context.ip,
        user_agent: context.user_agent,
      });

      const access = await tokens.signAccessToken(user.id);

      return {
        access_token: access.token,
        expires_in: access.expiresIn,
        refresh_token: refreshToken,
        user: {
          id: Number(user.id),
          username: user.username,
          full_name: user.full_name,
          ...rolesAndPermissions(user.user_roles),
        },
      };
    },

    async refresh(refreshToken, context) {
      if (!refreshToken) {
        throw new AppError('UNAUTHENTICATED', 'Sign in to continue');
      }

      const at = now();
      const row = await prisma.refreshToken.findUnique({
        where: { token_hash: hashRefreshToken(refreshToken) },
        select: {
          id: true,
          user_id: true,
          family_id: true,
          expires_at: true,
          revoked_at: true,
          user: { select: { tenant_id: true, is_active: true, deleted_at: true } },
        },
      });

      if (!row) {
        throw new AppError('UNAUTHENTICATED', 'Session ended. Sign in again.');
      }

      // A token that was already rotated is being replayed: assume theft and end every session in the family.
      if (row.revoked_at) {
        await revokeFamily(row.family_id, at);
        await recordAudit(prisma, logger, {
          tenant_id: row.user.tenant_id,
          actor_user_id: row.user_id,
          action: 'AUTH_FAILED',
          entity_id: row.user_id,
          ip: context.ip,
          user_agent: context.user_agent,
          after: { reason: 'refresh_reuse' },
        });
        throw new AppError('UNAUTHENTICATED', 'Session ended. Sign in again.');
      }

      if (row.expires_at <= at) {
        await prisma.refreshToken.update({ where: { id: row.id }, data: { revoked_at: at } });
        await recordAudit(prisma, logger, {
          tenant_id: row.user.tenant_id,
          actor_user_id: row.user_id,
          action: 'AUTH_FAILED',
          entity_id: row.user_id,
          ip: context.ip,
          user_agent: context.user_agent,
          after: { reason: 'refresh_expired' },
        });
        throw sessionExpired();
      }

      if (!row.user.is_active || row.user.deleted_at) {
        await revokeFamily(row.family_id, at);
        throw new AppError('UNAUTHENTICATED', 'This account is not active');
      }

      const nextToken = generateRefreshToken();
      const nextExpiry = addDays(at, settings.refreshTtlDays);

      /**
       * The claim is a conditional UPDATE, so two concurrent uses of the same cookie cannot both rotate: exactly one
       * sees `count = 1`, the other sees 0 and is treated as reuse.
       */
      const rotated = await prisma.$transaction(async (tx) => {
        const claim = await tx.refreshToken.updateMany({
          where: { id: row.id, revoked_at: null },
          data: { revoked_at: at },
        });
        if (claim.count === 0) return false;

        const created = await tx.refreshToken.create({
          data: {
            user_id: row.user_id,
            token_hash: hashRefreshToken(nextToken),
            family_id: row.family_id,
            expires_at: nextExpiry,
            user_agent: clip(context.user_agent, 255),
            ip: clip(context.ip, 45),
          },
        });

        await tx.refreshToken.update({ where: { id: row.id }, data: { replaced_by_id: created.id } });
        return true;
      });

      if (!rotated) {
        await revokeFamily(row.family_id, at);
        await recordAudit(prisma, logger, {
          tenant_id: row.user.tenant_id,
          actor_user_id: row.user_id,
          action: 'AUTH_FAILED',
          entity_id: row.user_id,
          ip: context.ip,
          user_agent: context.user_agent,
          after: { reason: 'refresh_race' },
        });
        throw new AppError('UNAUTHENTICATED', 'Session ended. Sign in again.');
      }

      const access = await tokens.signAccessToken(row.user_id);

      return { access_token: access.token, expires_in: access.expiresIn, refresh_token: nextToken };
    },

    async logout(refreshToken, context) {
      // Logging out with no cookie or a dead token is not an error: the desired state is already true.
      if (!refreshToken) return;

      const at = now();
      const row = await prisma.refreshToken.findUnique({
        where: { token_hash: hashRefreshToken(refreshToken) },
        select: { user_id: true, family_id: true, user: { select: { tenant_id: true } } },
      });

      if (!row) return;

      await revokeFamily(row.family_id, at);
      await recordAudit(prisma, logger, {
        tenant_id: row.user.tenant_id,
        actor_user_id: row.user_id,
        action: 'AUTH_LOGOUT',
        entity_id: row.user_id,
        ip: context.ip,
        user_agent: context.user_agent,
      });
    },

    verifyAccessToken(token) {
      return tokens.verifyAccessToken(token);
    },
  };
}
