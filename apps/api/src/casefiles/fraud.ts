import { FRAUD_STATUS_LABELS } from '@aasb/contracts';

import { AppError } from '../http/errors.js';
import { casefileWhere, resolveCasefileScope } from '../scope/casefile-scope.js';

import type { AuthContext } from '../auth/context.js';
import type { PrismaClient } from '../generated/prisma/client.js';
import type { CasefileFraudStatusResult, CasefileFraudStatusUpdate } from '@aasb/contracts';

/**
 * The audited Genuine / Suspected Fraud / Fraud status action. `is_flagged` and `flag_reason` are derived here so the
 * list badge cannot drift from the authoritative tri-state.
 */
export type CasefileFraudService = {
  change(
    auth: AuthContext,
    casefileId: bigint,
    input: CasefileFraudStatusUpdate,
    correlationId: string,
  ): Promise<CasefileFraudStatusResult>;
};

export function createCasefileFraudService(prisma: PrismaClient): CasefileFraudService {
  return {
    async change(auth, casefileId, input, correlationId) {
      if (!auth.permissions.includes('casefile.fraud.flag')) {
        throw AppError.forbidden('Missing permission: casefile.fraud.flag');
      }

      return prisma.$transaction(async (tx) => {
        const current = await tx.casefile.findFirst({
          where: {
            id: casefileId,
            tenant_id: auth.tenant_id,
            deleted_at: null,
            ...casefileWhere(resolveCasefileScope(auth), auth.user_id),
          },
          select: { id: true, fraud_status: true, row_version: true },
        });
        if (!current) throw AppError.notFound('Casefile not found');
        if (input.expected_version !== current.row_version) throw AppError.staleVersion();

        const changed = await tx.casefile.updateMany({
          where: {
            id: casefileId,
            tenant_id: auth.tenant_id,
            deleted_at: null,
            row_version: current.row_version,
          },
          data: {
            fraud_status: input.status,
            is_flagged: input.status !== 'GENUINE',
            flag_reason: input.status === 'GENUINE' ? null : input.remark.slice(0, 255),
            row_version: { increment: 1 },
          },
        });
        if (changed.count === 0) throw AppError.staleVersion();

        await tx.casefileEvent.create({
          data: {
            tenant_id: auth.tenant_id,
            casefile_id: casefileId,
            event_code: 'CASEFILE_FRAUD_STATUS_CHANGED',
            phase_from: null,
            phase_to: null,
            state_from: null,
            state_to: null,
            actor_user_id: auth.user_id,
            source: 'API',
            payload: {
              from: current.fraud_status,
              to: input.status,
              remark: input.remark,
            },
            correlation_id: correlationId,
          },
        });

        return {
          id: Number(casefileId),
          fraud_status: input.status,
          fraud_status_label: FRAUD_STATUS_LABELS[input.status],
          row_version: current.row_version + 1,
        };
      });
    },
  };
}
