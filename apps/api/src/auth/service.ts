import { createSecretBox } from '../crypto/secret-box.js';
import { AppError } from '../http/errors.js';
import { TENANT_PROFILE_SELECT, toTenantProfile, type TenantProfileRow } from '../tenant/profile.js';

import { recordAudit } from './audit.js';
import { rolesAndPermissions } from './context.js';
import { generatePasswordResetToken, hashPasswordResetToken } from './password-reset-token.js';
import { dummyPasswordCheck, hashPassword, verifyPassword } from './password.js';
import { generateRecoveryCodes, hashRecoveryCode } from './recovery-codes.js';
import { generateFamilyId, generateRefreshToken, hashRefreshToken } from './refresh-token.js';
import { createTokenService } from './tokens.js';
import { createTotpSecret, totpUri, verifyTotp } from './totp.js';

import type { PrismaClient } from '../generated/prisma/client.js';
import type { Mailer } from './mailer.js';
import type { AuthSettings } from './settings.js';
import type { TokenVerification } from './tokens.js';
import type { ChangePasswordRequest, ResetPasswordRequest, SessionUser, SignInRequest } from '@aasb/contracts';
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

export type MfaEnrolResult = {
  secret: string;
  otpauth_url: string;
};

export type AuthService = {
  signIn(input: SignInRequest, context: RequestContext): Promise<SignInResult>;
  refresh(refreshToken: string | null, context: RequestContext): Promise<RefreshResult>;
  logout(refreshToken: string | null, context: RequestContext): Promise<void>;
  changePassword(
    userId: bigint,
    input: ChangePasswordRequest,
    refreshToken: string | null,
    context: RequestContext,
  ): Promise<void>;
  requestPasswordReset(email: string, context: RequestContext, tenantSlug?: string): Promise<void>;
  /**
   * Issues the same single-use link for an account an administrator chose. Returns false when the account has no email
   * or the mailer failed. The link is never returned to the caller.
   */
  sendPasswordResetLink(userId: bigint): Promise<boolean>;
  resetPassword(input: ResetPasswordRequest, context: RequestContext): Promise<void>;
  startMfaEnrolment(userId: bigint): Promise<MfaEnrolResult>;
  confirmMfaEnrolment(userId: bigint, code: string, context: RequestContext): Promise<{ recovery_codes: string[] }>;
  /** The session payload for a token holder; null when the account has since been disabled. */
  getSession(userId: bigint): Promise<SessionUser | null>;
  verifyAccessToken(token: string): Promise<TokenVerification | null>;
};

export type AuthServiceDeps = {
  prisma: PrismaClient;
  logger: Logger;
  settings: AuthSettings;
  mailer: Mailer;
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

type SessionUserRow = {
  id: bigint;
  username: string;
  full_name: string;
  tenant: TenantProfileRow;
  user_roles: Parameters<typeof rolesAndPermissions>[0];
};

/** One shape for sign-in and session restore, so the two can never drift. */
function toSessionUser(user: SessionUserRow): SessionUser {
  return {
    id: Number(user.id),
    username: user.username,
    full_name: user.full_name,
    ...rolesAndPermissions(user.user_roles),
    tenant: toTenantProfile(user.tenant),
  };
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

function invalidResetLink(): AppError {
  return new AppError('INVALID_REQUEST', 'This reset link is invalid or has expired');
}

/**
 * The whole session lifecycle. HTTP is absent from this file on purpose: the routes set cookies, this decides what is
 * allowed. That keeps every rule testable with a fake Prisma and a fake clock.
 */
export function createAuthService({
  prisma,
  logger,
  settings,
  mailer,
  now = () => new Date(),
}: AuthServiceDeps): AuthService {
  const tokens = createTokenService(settings, now);
  const secretBox = createSecretBox(settings.appEncryptionKey);

  async function revokeFamily(familyId: string, at: Date): Promise<void> {
    await prisma.refreshToken.updateMany({
      where: { family_id: familyId, revoked_at: null },
      data: { revoked_at: at },
    });
  }

  /**
   * Counts a failed attempt against the account, locks it on the fifth, and writes the audit row. Used for a wrong
   * password and a wrong second factor, so neither can be brute-forced for free.
   */
  async function registerFailure(
    user: { id: bigint; tenant_id: bigint },
    at: Date,
    context: RequestContext,
    reason: string,
  ): Promise<void> {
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
      after: { reason, failed_attempts: failed.failed_attempts },
    });
  }

  /** TOTP first, then a single-use recovery code. Returns false for every kind of mismatch. */
  async function checkSecondFactor(
    user: { id: bigint; mfa_secret_enc: string | null },
    input: SignInRequest,
    at: Date,
  ): Promise<boolean> {
    if (!user.mfa_secret_enc) {
      logger.error({ user_id: String(user.id) }, 'two-factor enabled without a stored secret');
      return false;
    }

    const secret = secretBox.open(user.mfa_secret_enc, `mfa:${user.id}`);
    if (input.totp_code && (await verifyTotp(secret, input.totp_code))) return true;
    if (!input.recovery_code) return false;

    const hash = hashRecoveryCode(input.recovery_code);
    const match = await prisma.mfaRecoveryCode.findFirst({
      where: { user_id: user.id, code_hash: hash, used_at: null },
      select: { id: true },
    });
    if (!match) return false;

    await prisma.mfaRecoveryCode.update({ where: { id: match.id }, data: { used_at: at } });
    return true;
  }

  /**
   * Creates a single-use reset/invite token and mails the link. A new link invalidates any older unused one, so only
   * the latest email works. The token never leaves this function.
   */
  async function issueResetLink(user: { id: bigint; email: string | null }): Promise<boolean> {
    const address = user.email;
    if (!address) {
      logger.warn({ user_id: String(user.id) }, 'password reset requested for an account without an email');
      return false;
    }

    const at = now();
    const token = generatePasswordResetToken();

    await prisma.passwordResetToken.updateMany({
      where: { user_id: user.id, used_at: null },
      data: { used_at: at },
    });

    await prisma.passwordResetToken.create({
      data: {
        user_id: user.id,
        token_hash: hashPasswordResetToken(token),
        expires_at: addMinutes(at, settings.passwordResetTtlMinutes),
      },
    });

    const link = `${settings.webUrl.replace(/\/+$/, '')}/reset?token=${encodeURIComponent(token)}`;
    try {
      await mailer.sendPasswordReset(address, link);
      return true;
    } catch (error) {
      logger.error({ err: error, user_id: String(user.id) }, 'password reset mail failed');
      return false;
    }
  }

  return {
    async signIn(input, context) {
      const at = now();

      /**
       * The optional workspace slug scopes the lookup when more than one firm shares the deployment. Without it the
       * single-tenant deployment keeps working exactly as before. The web sends the slug resolved from the public
       * tenant lookup, so a second firm cannot authenticate by email alone.
       */
      let tenantId: bigint | undefined;
      if (input.tenant_slug) {
        const tenant = await prisma.tenant.findFirst({
          where: { slug: input.tenant_slug, status: 'ACTIVE' },
          select: { id: true },
        });
        if (!tenant) {
          await dummyPasswordCheck(input.password);
          logger.warn(
            { email: input.email, tenant: input.tenant_slug, ip: context.ip },
            'sign-in failed: unknown workspace',
          );
          throw invalidCredentials();
        }
        tenantId = tenant.id;
      }

      const user = await prisma.user.findFirst({
        where: {
          email: input.email,
          deleted_at: null,
          ...(tenantId === undefined ? {} : { tenant_id: tenantId }),
        },
        orderBy: { id: 'asc' },
        select: {
          id: true,
          tenant_id: true,
          username: true,
          full_name: true,
          password_hash: true,
          is_active: true,
          mfa_enabled: true,
          mfa_secret_enc: true,
          locked_until: true,
          tenant: { select: TENANT_PROFILE_SELECT },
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
        await registerFailure(user, at, context, 'password');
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

      if (user.mfa_enabled) {
        if (!input.totp_code && !input.recovery_code) {
          throw new AppError('MFA_REQUIRED', 'Enter the code from your authenticator app');
        }
        if (!(await checkSecondFactor(user, input, at))) {
          await registerFailure(user, at, context, 'mfa');
          throw invalidCredentials();
        }
      }

      const refreshToken = generateRefreshToken();
      const userAgent = clip(context.user_agent, 255);
      const ip = clip(context.ip, 45);

      await prisma.user.update({
        where: { id: user.id },
        data: { failed_attempts: 0, locked_until: null, last_seen_at: at },
      });

      // A new sign-in from the same browser/device replaces the old one. Without this, every sign-in left another
      // active family behind until its refresh expiry, which made one device appear as many sessions.
      if (userAgent !== null || ip !== null) {
        await prisma.refreshToken.updateMany({
          where: {
            user_id: user.id,
            revoked_at: null,
            ...(userAgent === null ? {} : { user_agent: userAgent }),
            ...(ip === null ? {} : { ip }),
          },
          data: { revoked_at: at },
        });
      }

      await prisma.refreshToken.create({
        data: {
          user_id: user.id,
          token_hash: hashRefreshToken(refreshToken),
          family_id: generateFamilyId(),
          expires_at: addDays(at, settings.refreshTtlDays),
          user_agent: userAgent,
          ip,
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
        user: toSessionUser(user),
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

    async changePassword(userId, input, refreshToken, context) {
      const at = now();
      const user = await prisma.user.findFirst({
        where: { id: userId, deleted_at: null },
        select: { id: true, tenant_id: true, password_hash: true },
      });

      if (!user) {
        throw new AppError('UNAUTHENTICATED', 'This account is not active');
      }

      if (!(await verifyPassword(input.current_password, user.password_hash))) {
        logger.warn({ user_id: String(userId), ip: context.ip }, 'password change rejected: current password');
        throw invalidCredentials();
      }

      if (await verifyPassword(input.new_password, user.password_hash)) {
        throw new AppError('BUSINESS_RULE_VIOLATION', 'The new password must be different from the current password');
      }

      const passwordHash = await hashPassword(input.new_password);
      await prisma.user.update({
        where: { id: user.id },
        data: { password_hash: passwordHash, password_changed_at: at, failed_attempts: 0, locked_until: null },
      });

      // Keep the caller's own session alive; every other device has to sign in again with the new password.
      const currentFamily = refreshToken
        ? (
            await prisma.refreshToken.findUnique({
              where: { token_hash: hashRefreshToken(refreshToken) },
              select: { family_id: true },
            })
          )?.family_id
        : undefined;

      await prisma.refreshToken.updateMany({
        where: {
          user_id: user.id,
          revoked_at: null,
          ...(currentFamily ? { family_id: { not: currentFamily } } : {}),
        },
        data: { revoked_at: at },
      });

      await recordAudit(prisma, logger, {
        tenant_id: user.tenant_id,
        actor_user_id: user.id,
        action: 'AUTH_PASSWORD_CHANGED',
        entity_id: user.id,
        ip: context.ip,
        user_agent: context.user_agent,
        after: { reason: 'change' },
      });
    },

    async requestPasswordReset(email, context, tenantSlug) {
      let tenantId: bigint | undefined;
      if (tenantSlug) {
        const tenant = await prisma.tenant.findFirst({
          where: { slug: tenantSlug, status: 'ACTIVE' },
          select: { id: true },
        });
        if (!tenant) {
          logger.info(
            { email, tenant: tenantSlug, ip: context.ip },
            'password reset requested for an unknown workspace',
          );
          return;
        }
        tenantId = tenant.id;
      }

      const user = await prisma.user.findFirst({
        where: {
          email,
          deleted_at: null,
          is_active: true,
          ...(tenantId === undefined ? {} : { tenant_id: tenantId }),
        },
        select: { id: true, email: true },
      });

      // The route answers 204 either way; the log is the only place the difference is visible.
      if (!user) {
        logger.info({ email, ip: context.ip }, 'password reset requested for an unknown or inactive account');
        return;
      }

      await issueResetLink(user);
    },

    async sendPasswordResetLink(userId) {
      const user = await prisma.user.findFirst({
        where: { id: userId, deleted_at: null, is_active: true },
        select: { id: true, email: true },
      });

      if (!user) return false;
      return issueResetLink(user);
    },

    async resetPassword(input, context) {
      const at = now();
      const row = await prisma.passwordResetToken.findUnique({
        where: { token_hash: hashPasswordResetToken(input.token) },
        select: {
          id: true,
          user_id: true,
          expires_at: true,
          used_at: true,
          user: { select: { tenant_id: true, password_hash: true, deleted_at: true } },
        },
      });

      if (!row || row.used_at || row.expires_at <= at || row.user.deleted_at) {
        throw invalidResetLink();
      }

      if (await verifyPassword(input.new_password, row.user.password_hash)) {
        throw new AppError('BUSINESS_RULE_VIOLATION', 'The new password must be different from the current password');
      }

      const passwordHash = await hashPassword(input.new_password);

      const consumed = await prisma.$transaction(async (tx) => {
        const claim = await tx.passwordResetToken.updateMany({
          where: { id: row.id, used_at: null },
          data: { used_at: at },
        });
        if (claim.count === 0) return false;

        await tx.user.update({
          where: { id: row.user_id },
          data: { password_hash: passwordHash, password_changed_at: at, failed_attempts: 0, locked_until: null },
        });

        // A reset is also the recovery path for a compromised account: end every session.
        await tx.refreshToken.updateMany({
          where: { user_id: row.user_id, revoked_at: null },
          data: { revoked_at: at },
        });

        return true;
      });

      if (!consumed) throw invalidResetLink();

      await recordAudit(prisma, logger, {
        tenant_id: row.user.tenant_id,
        actor_user_id: row.user_id,
        action: 'AUTH_RESET',
        entity_id: row.user_id,
        ip: context.ip,
        user_agent: context.user_agent,
        after: { reason: 'reset' },
      });
    },

    async startMfaEnrolment(userId) {
      const user = await prisma.user.findFirst({
        where: { id: userId, deleted_at: null },
        select: { id: true, email: true, username: true, mfa_enabled: true },
      });

      if (!user) {
        throw new AppError('UNAUTHENTICATED', 'This account is not active');
      }
      if (user.mfa_enabled) {
        throw new AppError('CONFLICT', 'Two-factor authentication is already enabled');
      }

      const secret = createTotpSecret();
      await prisma.user.update({
        where: { id: user.id },
        data: { mfa_secret_enc: secretBox.seal(secret, `mfa:${user.id}`), mfa_enabled: false },
      });

      return { secret, otpauth_url: totpUri(secret, user.email ?? user.username) };
    },

    async confirmMfaEnrolment(userId, code, context) {
      const user = await prisma.user.findFirst({
        where: { id: userId, deleted_at: null },
        select: { id: true, tenant_id: true, mfa_enabled: true, mfa_secret_enc: true },
      });

      if (!user) {
        throw new AppError('UNAUTHENTICATED', 'This account is not active');
      }
      if (!user.mfa_secret_enc) {
        throw new AppError('BUSINESS_RULE_VIOLATION', 'Start two-factor enrolment first');
      }

      const secret = secretBox.open(user.mfa_secret_enc, `mfa:${user.id}`);
      if (!(await verifyTotp(secret, code))) {
        throw new AppError('INVALID_CREDENTIALS', 'That code is not valid');
      }

      const recoveryCodes = generateRecoveryCodes();

      await prisma.$transaction([
        prisma.user.update({ where: { id: user.id }, data: { mfa_enabled: true } }),
        prisma.mfaRecoveryCode.deleteMany({ where: { user_id: user.id } }),
        prisma.mfaRecoveryCode.createMany({
          data: recoveryCodes.map((recoveryCode) => ({
            user_id: user.id,
            code_hash: hashRecoveryCode(recoveryCode),
          })),
        }),
      ]);

      await recordAudit(prisma, logger, {
        tenant_id: user.tenant_id,
        actor_user_id: user.id,
        action: 'AUTH_MFA_ENABLED',
        entity_id: user.id,
        ip: context.ip,
        user_agent: context.user_agent,
      });

      return { recovery_codes: recoveryCodes };
    },

    async getSession(userId) {
      const user = await prisma.user.findFirst({
        where: { id: userId, is_active: true, deleted_at: null },
        select: {
          id: true,
          username: true,
          full_name: true,
          tenant: { select: TENANT_PROFILE_SELECT },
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

      return user ? toSessionUser(user) : null;
    },

    verifyAccessToken(token) {
      return tokens.verifyAccessToken(token);
    },
  };
}
