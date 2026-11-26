import { AppError } from '../http/errors.js';
import { casefileWhere, resolveCasefileScope } from '../scope/casefile-scope.js';

import { assertCanReadCasefiles } from './store.js';

import type { AuthContext } from '../auth/context.js';
import type { PrismaClient } from '../generated/prisma/client.js';
import type { CasefileActivity } from '@aasb/contracts';

/**
 * Per-casefile event feed. The casefile scope is the authorisation boundary; the caller only ever sees events for a
 * file it may read. The UI decides whether to offer the admin “View all” entry point.
 */
export type CasefileActivityService = {
  list(auth: AuthContext, casefileId: bigint, limit: number): Promise<CasefileActivity[]>;
};

export function createCasefileActivityService(prisma: PrismaClient): CasefileActivityService {
  return {
    async list(auth, casefileId, limit) {
      assertCanReadCasefiles(auth);

      const visible = await prisma.casefile.findFirst({
        where: {
          id: casefileId,
          tenant_id: auth.tenant_id,
          deleted_at: null,
          ...casefileWhere(resolveCasefileScope(auth), auth.user_id),
        },
        select: { id: true },
      });
      if (!visible) throw AppError.notFound('Casefile not found');

      const rows = await prisma.casefileEvent.findMany({
        where: { casefile_id: casefileId, tenant_id: auth.tenant_id },
        orderBy: { occurred_at: 'desc' },
        take: limit,
        select: {
          id: true,
          event_code: true,
          phase_from: true,
          phase_to: true,
          state_from: true,
          state_to: true,
          actor_user_id: true,
          source: true,
          payload: true,
          occurred_at: true,
        },
      });

      const actorIds = [...new Set(rows.flatMap((row) => (row.actor_user_id === null ? [] : [row.actor_user_id])))];
      const users =
        actorIds.length === 0
          ? []
          : await prisma.user.findMany({
              where: { id: { in: actorIds } },
              select: { id: true, username: true, full_name: true },
            });
      const names = new Map(
        users.map((user) => [String(user.id), user.username?.trim() || user.full_name || 'Former user']),
      );

      return rows.map((row) => ({
        id: Number(row.id),
        event_code: row.event_code,
        phase_from: row.phase_from as CasefileActivity['phase_from'],
        phase_to: row.phase_to as CasefileActivity['phase_to'],
        state_from: row.state_from as CasefileActivity['state_from'],
        state_to: row.state_to as CasefileActivity['state_to'],
        actor_user_id: row.actor_user_id === null ? null : Number(row.actor_user_id),
        actor_name: row.actor_user_id === null ? null : (names.get(String(row.actor_user_id)) ?? null),
        source: row.source as CasefileActivity['source'],
        payload: row.payload,
        occurred_at: row.occurred_at.toISOString(),
      }));
    },
  };
}
