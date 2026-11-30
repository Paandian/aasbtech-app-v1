import type { AuthContext } from '../auth/context.js';
import type { PrismaClient } from '../generated/prisma/client.js';
import type { TransitionService } from './transitions.js';
import type { CaseActionCode, CasefileBulkAccept, CasefileBulkAcceptResult } from '@aasb/contracts';

/**
 * Bulk acceptance for My Tasks. Each file resolves its own active-role action, so a partial failure is reported per
 * row and one bad file never rolls back the others. The transition service remains the only state-machine write path.
 */
export type CasefileBulkService = {
  accept(auth: AuthContext, input: CasefileBulkAccept, correlationId: string): Promise<CasefileBulkAcceptResult>;
};

const ACTION_BY_ROLE: Record<string, CaseActionCode | undefined> = {
  ADJUSTER: 'ACCEPT_ASSIGNMENT',
  EDITOR: 'ACCEPT_EDITING',
  CLERK: 'ACCEPT_FORMATTING',
};

export function createCasefileBulkService(prisma: PrismaClient, transitions: TransitionService): CasefileBulkService {
  return {
    async accept(auth, input, correlationId) {
      const results: CasefileBulkAcceptResult['results'] = [];

      for (const id of input.ids) {
        try {
          const assignment = await prisma.casefileAssignment.findFirst({
            where: {
              casefile_id: BigInt(id),
              user_id: auth.user_id,
              ended_at: null,
            },
            select: { role_type: true },
          });
          if (!assignment) throw new Error('This file is not assigned to you.');

          const action = ACTION_BY_ROLE[assignment.role_type];
          if (!action) throw new Error('This assignment role cannot be accepted in bulk.');

          const expected = input.expected_versions?.[String(id)];
          await transitions.apply(
            auth,
            BigInt(id),
            { action, ...(expected ? { expected_version: expected } : {}) },
            `bulk-${correlationId}-${String(id)}`,
          );
          results.push({ id, ok: true });
        } catch (error) {
          results.push({
            id,
            ok: false,
            error: error instanceof Error ? error.message : 'Could not accept this file.',
          });
        }
      }

      return { results };
    },
  };
}
