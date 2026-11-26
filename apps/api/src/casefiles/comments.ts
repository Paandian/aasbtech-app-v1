import { AppError } from '../http/errors.js';
import { casefileWhere, resolveCasefileScope } from '../scope/casefile-scope.js';

import { assertCanReadCasefiles } from './store.js';

import type { AuthContext } from '../auth/context.js';
import type { PrismaClient } from '../generated/prisma/client.js';
import type { CasefileComment } from '@aasb/contracts';

/**
 * Casefile comments. Read access is the casefile scope; posting is allowed to anyone who can read the file (V3's
 * comment thread was a collaboration surface). Deleting is management (`casefile.update`) and is soft, with an event.
 */
export type CasefileCommentService = {
  list(auth: AuthContext, casefileId: bigint): Promise<CasefileComment[]>;
  create(auth: AuthContext, casefileId: bigint, body: string, correlationId: string): Promise<CasefileComment>;
  remove(auth: AuthContext, casefileId: bigint, commentId: bigint, correlationId: string): Promise<void>;
};

async function assertVisible(prisma: PrismaClient, auth: AuthContext, casefileId: bigint): Promise<void> {
  assertCanReadCasefiles(auth);
  const row = await prisma.casefile.findFirst({
    where: {
      id: casefileId,
      tenant_id: auth.tenant_id,
      deleted_at: null,
      ...casefileWhere(resolveCasefileScope(auth), auth.user_id),
    },
    select: { id: true },
  });
  if (!row) throw AppError.notFound('Casefile not found');
}

function userName(user: { username: string | null; full_name: string } | null): string {
  return user?.username?.trim() || user?.full_name || 'Former user';
}

function toComment(
  row: { id: bigint; user_id: bigint; body: string; created_at: Date; edited_at: Date | null },
  name: string,
): CasefileComment {
  return {
    id: Number(row.id),
    user_id: Number(row.user_id),
    user_name: name,
    body: row.body,
    created_at: row.created_at.toISOString(),
    edited_at: row.edited_at?.toISOString() ?? null,
  };
}

export function createCasefileCommentService(prisma: PrismaClient): CasefileCommentService {
  return {
    async list(auth, casefileId) {
      await assertVisible(prisma, auth, casefileId);

      const rows = await prisma.casefileComment.findMany({
        where: { casefile_id: casefileId, deleted_at: null },
        orderBy: { created_at: 'asc' },
        select: { id: true, user_id: true, body: true, created_at: true, edited_at: true },
      });

      const userIds = [...new Set(rows.map((row) => row.user_id))];
      const users =
        userIds.length === 0
          ? []
          : await prisma.user.findMany({
              where: { id: { in: userIds } },
              select: { id: true, username: true, full_name: true },
            });
      const names = new Map(users.map((user) => [String(user.id), userName(user)]));

      return rows.map((row) => toComment(row, names.get(String(row.user_id)) ?? 'Former user'));
    },

    async create(auth, casefileId, body, correlationId) {
      await assertVisible(prisma, auth, casefileId);

      return prisma.$transaction(async (tx) => {
        const row = await tx.casefileComment.create({
          data: { casefile_id: casefileId, user_id: auth.user_id, body },
          select: { id: true, user_id: true, body: true, created_at: true, edited_at: true },
        });

        await tx.casefileEvent.create({
          data: {
            tenant_id: auth.tenant_id,
            casefile_id: casefileId,
            event_code: 'COMMENT_ADDED',
            actor_user_id: auth.user_id,
            source: 'API',
            payload: { comment_id: Number(row.id) },
            correlation_id: correlationId,
          },
        });

        const user = await tx.user.findUnique({
          where: { id: auth.user_id },
          select: { username: true, full_name: true },
        });

        return toComment(row, userName(user));
      });
    },

    async remove(auth, casefileId, commentId, correlationId) {
      if (!auth.permissions.includes('casefile.update')) {
        throw AppError.forbidden('Missing permission: casefile.update');
      }
      await assertVisible(prisma, auth, casefileId);

      await prisma.$transaction(async (tx) => {
        const row = await tx.casefileComment.findFirst({
          where: { id: commentId, casefile_id: casefileId, deleted_at: null },
          select: { id: true },
        });
        if (!row) throw AppError.notFound('Comment not found');

        await tx.casefileComment.update({ where: { id: commentId }, data: { deleted_at: new Date() } });

        await tx.casefileEvent.create({
          data: {
            tenant_id: auth.tenant_id,
            casefile_id: casefileId,
            event_code: 'COMMENT_DELETED',
            actor_user_id: auth.user_id,
            source: 'API',
            payload: { comment_id: Number(commentId) },
            correlation_id: correlationId,
          },
        });
      });
    },
  };
}
