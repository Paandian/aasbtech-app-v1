import { AppError } from '../http/errors.js';

import { resolveCasefileFields } from './fields.js';
import { buildReference } from './store.js';

import type { AuthContext } from '../auth/context.js';
import type { PrismaClient } from '../generated/prisma/client.js';
import type { CasefileCreate, CasefileCreateResult } from '@aasb/contracts';

/**
 * `POST /casefiles` — the Add Case dialog.
 *
 * V3 set `fileStatus = 'NEW'`, `flag = 1`, `caseFrom = 'ORGANIC'` and `createdBy` itself. V4 keeps the structural part:
 * `INTAKE` / `UNASSIGNED`, `legacy_case_from = 'ORGANIC'`, its own event and `created_by`. V3's `flag = 1` is the normal
 * value (45,624 of 45,626 rows), so it is not V4's `is_flagged` warning flag and stays false here.
 */
export type CasefileCreateService = {
  create(auth: AuthContext, input: CasefileCreate, correlationId: string): Promise<CasefileCreateResult>;
};

export function createCasefileCreateService(prisma: PrismaClient): CasefileCreateService {
  return {
    async create(auth, input, correlationId) {
      if (!auth.permissions.includes('casefile.create')) {
        throw AppError.forbidden('Missing permission: casefile.create');
      }

      const fields = await resolveCasefileFields(prisma, auth, input, { enforceBranchScope: true });

      const workflow = await prisma.workflowDefinition.findFirst({
        where: { tenant_id: auth.tenant_id, code: 'BI', is_active: true },
        select: { id: true },
      });
      if (!workflow) throw AppError.businessRule('No active workflow is configured for this tenant');

      const createdAt = new Date();

      const id = await prisma.$transaction(async (tx) => {
        const created = await tx.casefile.create({
          data: {
            ...fields.data,
            tenant_id: auth.tenant_id,
            workflow_definition_id: workflow.id,
            phase: 'INTAKE',
            work_state: 'UNASSIGNED',
            created_by: auth.user_id,
            created_at: createdAt,
            legacy_case_from: 'ORGANIC',
          },
          select: { id: true },
        });

        await tx.casefileEvent.create({
          data: {
            tenant_id: auth.tenant_id,
            casefile_id: created.id,
            event_code: 'REGISTERED',
            phase_to: 'INTAKE',
            state_to: 'UNASSIGNED',
            actor_user_id: auth.user_id,
            source: 'API',
            payload: {
              claim_no: fields.data.claim_no,
              department_id: Number(fields.data.department_id),
              insurer_id: Number(fields.data.insurer_id),
              branch_id: fields.data.branch_id === null ? null : Number(fields.data.branch_id),
              file_classification_id:
                fields.data.file_classification_id === null ? null : Number(fields.data.file_classification_id),
              origin: 'ORGANIC',
            },
            correlation_id: correlationId,
          },
        });

        return created.id;
      });

      return {
        id: Number(id),
        reference: buildReference({
          id,
          created_at: createdAt,
          departmentName: fields.departmentName,
          classificationCode: fields.classificationCode,
          branchCode: fields.branchCode,
        }),
      };
    },
  };
}
