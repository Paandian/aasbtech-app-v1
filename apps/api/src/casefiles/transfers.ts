import { AppError } from '../http/errors.js';
import { casefileWhere, resolveCasefileScope } from '../scope/casefile-scope.js';

import type { AuthContext } from '../auth/context.js';
import type { PrismaClient } from '../generated/prisma/client.js';
import type { CasefileTransfer, CasefileTransferResult } from '@aasb/contracts';

/**
 * Adjuster/clerk transfer. A transfer is an assignment operation, not a workflow transition: the phase and work state
 * stay where they are. The branch is never changed here; branch handoff is the HQ Assign branch action.
 */
export type CasefileTransferService = {
  transfer(
    auth: AuthContext,
    casefileId: bigint,
    input: CasefileTransfer,
    correlationId: string,
  ): Promise<CasefileTransferResult>;
};

export function createCasefileTransferService(prisma: PrismaClient): CasefileTransferService {
  return {
    async transfer(auth, casefileId, input, correlationId) {
      if (!auth.permissions.includes('casefile.transfer')) {
        throw AppError.forbidden('Missing permission: casefile.transfer');
      }

      const casefile = await prisma.casefile.findFirst({
        where: {
          id: casefileId,
          tenant_id: auth.tenant_id,
          deleted_at: null,
          ...casefileWhere(resolveCasefileScope(auth), auth.user_id),
        },
        select: { id: true, phase: true, branch_id: true, row_version: true },
      });
      if (!casefile) throw AppError.notFound('Casefile not found');
      if (casefile.phase === 'CLOSED' || casefile.phase === 'CANCELLED') {
        throw AppError.businessRule('A closed or cancelled casefile cannot be transferred.');
      }
      if (casefile.row_version !== input.expected_version) throw AppError.staleVersion();

      const current = await prisma.casefileAssignment.findFirst({
        where: { casefile_id: casefileId, role_type: input.role, ended_at: null },
        select: { id: true, user_id: true, accepted_at: true },
      });
      if (!current) {
        throw AppError.businessRule(`This file has no active ${input.role.toLowerCase()} to transfer.`);
      }
      if (current.user_id === BigInt(input.assignee_user_id)) {
        throw AppError.businessRule('Choose a different person.');
      }

      const assignee = await prisma.user.findFirst({
        where: {
          id: BigInt(input.assignee_user_id),
          tenant_id: auth.tenant_id,
          is_active: true,
          deleted_at: null,
          ...(casefile.branch_id === null ? {} : { user_branches: { some: { branch_id: casefile.branch_id } } }),
        },
        select: { id: true },
      });
      if (!assignee) {
        throw AppError.businessRule(
          casefile.branch_id === null ? 'That user is not active.' : 'That user does not belong to the file branch.',
        );
      }

      const now = new Date();
      const eventCode = input.role === 'ADJUSTER' ? 'ADJUSTER_TRANSFERRED' : 'CLERK_TRANSFERRED';

      return prisma.$transaction(async (tx) => {
        const ended = await tx.casefileAssignment.updateMany({
          where: { id: current.id, ended_at: null },
          data: { ended_at: now, end_reason: 'TRANSFERRED', active_key: null },
        });
        if (ended.count === 0) throw AppError.staleVersion();

        await tx.casefileAssignment.create({
          data: {
            casefile_id: casefileId,
            role_type: input.role,
            user_id: assignee.id,
            branch_id: casefile.branch_id,
            assigned_by: auth.user_id,
            assigned_at: now,
            // A transfer after acceptance keeps the work moving; before acceptance the new person still accepts.
            accepted_at: current.accepted_at === null ? null : now,
            active_key: `${String(casefileId)}:${input.role}`,
          },
        });

        const updated = await tx.casefile.updateMany({
          where: { id: casefileId, row_version: casefile.row_version },
          data: { row_version: { increment: 1 } },
        });
        if (updated.count === 0) throw AppError.staleVersion();

        await tx.casefileEvent.create({
          data: {
            tenant_id: auth.tenant_id,
            casefile_id: casefileId,
            event_code: eventCode,
            phase_from: null,
            phase_to: null,
            state_from: null,
            state_to: null,
            actor_user_id: auth.user_id,
            source: 'API',
            payload: {
              role: input.role,
              from_user_id: Number(current.user_id),
              to_user_id: Number(assignee.id),
              ...(input.comment ? { comment: input.comment } : {}),
            },
            correlation_id: correlationId,
            occurred_at: now,
          },
        });

        return { id: Number(casefileId), row_version: casefile.row_version + 1 };
      });
    },
  };
}
