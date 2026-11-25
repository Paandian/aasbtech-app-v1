import { AppError } from '../http/errors.js';
import { casefileWhere, resolveCasefileScope } from '../scope/casefile-scope.js';

import type { AuthContext } from '../auth/context.js';
import type { PrismaClient } from '../generated/prisma/client.js';
import type { CasefilePatch } from '@aasb/contracts';

/**
 * `PATCH /casefiles/:id` — fields only, never the workflow position. Every save writes a `CASE_EDITED` event listing the
 * columns that changed, so the audit tab can answer "who changed the insured name, and when" — something V3 could not.
 */

type CasefileUpdateData = NonNullable<Parameters<PrismaClient['casefile']['updateMany']>[0]>['data'];

const ID_FIELDS = new Set([
  'branch_id',
  'department_id',
  'file_classification_id',
  'insurer_id',
  'handler_id',
  'state_id',
  'district_id',
]);

const DATE_FIELDS = new Set([
  'received_at',
  'insurer_assigned_at',
  'date_of_loss',
  'cover_from',
  'cover_to',
  'police_report_date',
]);

export type CasefileUpdateService = {
  update(
    auth: AuthContext,
    casefileId: bigint,
    patch: CasefilePatch,
    correlationId: string,
  ): Promise<{ id: number; row_version: number }>;
};

export function createCasefileUpdateService(prisma: PrismaClient): CasefileUpdateService {
  return {
    async update(auth, casefileId, patch, correlationId) {
      if (!auth.permissions.includes('casefile.update')) {
        throw AppError.forbidden('Missing permission: casefile.update');
      }

      const { expected_version, ...fields } = patch;
      const data: Record<string, unknown> = {};

      for (const [key, value] of Object.entries(fields)) {
        if (value === undefined) continue;

        if (ID_FIELDS.has(key)) {
          data[key] = value === null ? null : BigInt(value as number);
        } else if (DATE_FIELDS.has(key)) {
          data[key] = value === null ? null : new Date(`${String(value)}T00:00:00.000Z`);
        } else if (key === 'time_of_loss') {
          const time = value === null ? null : String(value);
          data[key] = time === null ? null : new Date(`1970-01-01T${time.length === 5 ? `${time}:00` : time}Z`);
        } else {
          data[key] = value;
        }
      }

      const changed = Object.keys(data);
      if (changed.length === 0) {
        throw new AppError('BUSINESS_RULE_VIOLATION', 'No fields to update.');
      }

      return prisma.$transaction(async (tx) => {
        const casefile = await tx.casefile.findFirst({
          where: {
            id: casefileId,
            tenant_id: auth.tenant_id,
            deleted_at: null,
            ...casefileWhere(resolveCasefileScope(auth), auth.user_id),
          },
          select: { id: true, row_version: true },
        });
        if (!casefile) throw AppError.notFound('Casefile not found');

        if (expected_version !== casefile.row_version) throw AppError.staleVersion();

        await tx.casefile.update({
          where: { id: casefileId },
          data: { ...(data as CasefileUpdateData), row_version: { increment: 1 } },
        });

        await tx.casefileEvent.create({
          data: {
            tenant_id: auth.tenant_id,
            casefile_id: casefileId,
            event_code: 'CASE_EDITED',
            actor_user_id: auth.user_id,
            source: 'API',
            payload: { fields: changed },
            correlation_id: correlationId,
          },
        });

        return { id: Number(casefileId), row_version: casefile.row_version + 1 };
      });
    },
  };
}
