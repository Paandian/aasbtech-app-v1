import { AppError } from '../http/errors.js';

import { recordAdminAudit } from './audit.js';

import type { AuthContext } from '../auth/context.js';
import type { PrismaClient } from '../generated/prisma/client.js';
import type { AdminRequestContext } from './users.js';
import type {
  AdminSessionListQuery,
  AdminSessionPage,
  AdminSessionRevokeResult,
  AdminSessionRow,
} from '@aasb/contracts';
import type { Logger } from 'pino';

/**
 * Active refresh-token families. A family is one signed-in browser/device; rotating a refresh token keeps the family
 * and revokes the previous token. Revoking here ends that family, so the next refresh fails and the user must sign in
 * again.
 */
export type AdminSessionsService = {
  list(auth: AuthContext, query: AdminSessionListQuery): Promise<AdminSessionPage>;
  revoke(auth: AuthContext, familyId: string, context: AdminRequestContext): Promise<AdminSessionRevokeResult>;
};

type SessionRow = {
  family_ids: string;
  families: number | bigint;
  user_id: bigint;
  username: string;
  full_name: string;
  email: string | null;
  user_agent: string | null;
  ip: string | null;
  created_at: Date;
  expires_at: Date;
  last_seen_at: Date | null;
  mfa_enabled: number | bigint | boolean;
};

const FAMILY_ID = /^[A-Za-z0-9_-]{8,64}$/;

export function createAdminSessionsService(prisma: PrismaClient, logger: Logger): AdminSessionsService {
  return {
    async list(auth, query) {
      const pattern = query.q ? `%${query.q}%` : null;
      const skip = (query.page - 1) * query.page_size;

      const [countRows, rows] = await Promise.all([
        prisma.$queryRaw<Array<{ total: bigint | number }>>`
          SELECT COUNT(DISTINCT CONCAT(rt.user_id, '|', COALESCE(rt.user_agent, ''), '|', COALESCE(rt.ip, ''))) AS total
          FROM refresh_token rt
          JOIN \`user\` u ON u.id = rt.user_id
          WHERE rt.revoked_at IS NULL
            AND rt.expires_at > UTC_TIMESTAMP(3)
            AND u.tenant_id = ${auth.tenant_id}
            AND u.deleted_at IS NULL
            AND (${pattern} IS NULL OR u.username LIKE ${pattern} OR u.full_name LIKE ${pattern})
        `,
        /**
         * One row per user + device + address. A repeated sign-in creates a new refresh-token family with the same
         * signature; grouping makes that visible as "2 sessions" instead of two indistinguishable rows. Revoking the
         * row revokes every family in it.
         */
        prisma.$queryRaw<SessionRow[]>`
          SELECT rt.user_id,
                 u.username,
                 u.full_name,
                 u.email,
                 MAX(rt.user_agent) AS user_agent,
                 MAX(rt.ip) AS ip,
                 COUNT(DISTINCT rt.family_id) AS families,
                 GROUP_CONCAT(DISTINCT rt.family_id ORDER BY rt.family_id SEPARATOR ',') AS family_ids,
                 MIN(rt.created_at) AS created_at,
                 MAX(rt.expires_at) AS expires_at,
                 u.last_seen_at,
                 u.mfa_enabled
          FROM refresh_token rt
          JOIN \`user\` u ON u.id = rt.user_id
          WHERE rt.revoked_at IS NULL
            AND rt.expires_at > UTC_TIMESTAMP(3)
            AND u.tenant_id = ${auth.tenant_id}
            AND u.deleted_at IS NULL
            AND (${pattern} IS NULL OR u.username LIKE ${pattern} OR u.full_name LIKE ${pattern})
          GROUP BY rt.user_id, u.username, u.full_name, u.email, rt.user_agent, rt.ip, u.last_seen_at, u.mfa_enabled
          ORDER BY MIN(rt.created_at) DESC
          LIMIT ${query.page_size} OFFSET ${skip}
        `,
      ]);

      const total = Number(countRows[0]?.total ?? 0);
      const data: AdminSessionRow[] = rows.map((row) => ({
        family_ids: row.family_ids.split(',').filter((id) => id.length > 0),
        families: Number(row.families),
        user_id: Number(row.user_id),
        username: row.username,
        full_name: row.full_name,
        email: row.email,
        user_agent: row.user_agent,
        ip: row.ip,
        created_at: row.created_at.toISOString(),
        expires_at: row.expires_at.toISOString(),
        last_seen_at: row.last_seen_at?.toISOString() ?? null,
        mfa_enabled: Boolean(row.mfa_enabled),
      }));

      return { data, meta: { page: query.page, page_size: query.page_size, total } };
    },

    async revoke(auth, familyId, context) {
      if (!FAMILY_ID.test(familyId)) throw AppError.notFound('Session not found');

      const row = await prisma.refreshToken.findFirst({
        where: {
          family_id: familyId,
          revoked_at: null,
          user: { tenant_id: auth.tenant_id, deleted_at: null },
        },
        select: { user_id: true },
      });
      if (!row) throw AppError.notFound('Session not found');

      const at = new Date();
      const result = await prisma.refreshToken.updateMany({
        where: { family_id: familyId, revoked_at: null },
        data: { revoked_at: at },
      });

      await recordAdminAudit(prisma, logger, {
        tenant_id: auth.tenant_id,
        actor_user_id: auth.user_id,
        action: 'ADMIN_SESSION_REVOKED',
        entity_type: 'refresh_token_family',
        entity_id: row.user_id,
        ip: context.ip,
        user_agent: context.user_agent,
        after: { family_id: familyId, revoked: result.count },
      });

      return { family_id: familyId, revoked: result.count > 0 };
    },
  };
}
