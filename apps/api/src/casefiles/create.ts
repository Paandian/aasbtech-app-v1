import { AppError } from '../http/errors.js';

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

function businessDate(value: string): Date {
  return new Date(`${value}T00:00:00.000Z`);
}

function optionalText(value: string | undefined): string | null {
  const trimmed = value?.trim() ?? '';
  return trimmed.length > 0 ? trimmed : null;
}

export function createCasefileCreateService(prisma: PrismaClient): CasefileCreateService {
  return {
    async create(auth, input, correlationId) {
      if (!auth.permissions.includes('casefile.create')) {
        throw AppError.forbidden('Missing permission: casefile.create');
      }

      const branchId = input.branch_id === null || input.branch_id === undefined ? null : BigInt(input.branch_id);
      const classificationId =
        input.file_classification_id === null || input.file_classification_id === undefined
          ? null
          : BigInt(input.file_classification_id);
      const handlerId = input.handler_id === null || input.handler_id === undefined ? null : BigInt(input.handler_id);
      const stateId = input.state_id === null || input.state_id === undefined ? null : BigInt(input.state_id);

      /**
       * A branch-scoped creator must create inside one of their branches, otherwise the new file would disappear from
       * their own queue (the same reason a branch-scoped list has no rows without a branch).
       */
      const branchScoped =
        auth.permissions.includes('casefile.read.branch') && !auth.permissions.includes('casefile.read.all');
      if (branchScoped) {
        if (branchId === null) throw AppError.businessRule('Choose one of your branches');
        if (!auth.branch_ids.includes(branchId)) {
          throw AppError.forbidden('That branch is outside your scope');
        }
      }

      const [department, insurer, classification, branch, handler, state, workflow] = await Promise.all([
        prisma.department.findFirst({
          where: { id: BigInt(input.department_id), tenant_id: auth.tenant_id, deleted_at: null, is_active: true },
          select: { id: true, name: true },
        }),
        prisma.insurer.findFirst({
          where: { id: BigInt(input.insurer_id), tenant_id: auth.tenant_id, deleted_at: null, is_active: true },
          select: { id: true, name: true },
        }),
        classificationId === null
          ? Promise.resolve(null)
          : prisma.fileClassification.findFirst({
              where: { id: classificationId, department_id: BigInt(input.department_id), is_active: true },
              select: { id: true, code: true },
            }),
        branchId === null
          ? Promise.resolve(null)
          : prisma.branch.findFirst({
              where: { id: branchId, tenant_id: auth.tenant_id, deleted_at: null, is_active: true },
              select: { id: true, code: true },
            }),
        handlerId === null
          ? Promise.resolve(null)
          : prisma.handler.findFirst({
              where: { id: handlerId, insurer_id: BigInt(input.insurer_id), is_active: true },
              select: { id: true },
            }),
        stateId === null
          ? Promise.resolve(null)
          : prisma.state.findFirst({
              where: { id: stateId, tenant_id: auth.tenant_id, is_active: true },
              select: { id: true },
            }),
        prisma.workflowDefinition.findFirst({
          where: { tenant_id: auth.tenant_id, code: 'BI', is_active: true },
          select: { id: true },
        }),
      ]);

      if (!department) throw AppError.businessRule('Department is not available');
      if (!insurer) throw AppError.businessRule('Insurer is not available');
      if (classificationId !== null && !classification) {
        throw AppError.businessRule('The classification does not belong to the chosen department');
      }
      if (branchId !== null && !branch) throw AppError.businessRule('Branch is not available');
      if (handlerId !== null && !handler) {
        throw AppError.businessRule('The handler does not belong to the chosen insurer');
      }
      if (stateId !== null && !state) throw AppError.businessRule('State is not available');
      if (!workflow) throw AppError.businessRule('No active workflow is configured for this tenant');

      const claimNo = input.claim_no.trim();
      const vehicleNo = optionalText(input.vehicle_no);
      const assignmentDate = businessDate(input.date_of_assignment);
      const lossDate = businessDate(input.date_of_loss);
      const createdAt = new Date();

      const id = await prisma.$transaction(async (tx) => {
        const created = await tx.casefile.create({
          data: {
            tenant_id: auth.tenant_id,
            workflow_definition_id: workflow.id,
            phase: 'INTAKE',
            work_state: 'UNASSIGNED',
            department_id: department.id,
            file_classification_id: classification?.id ?? null,
            branch_id: branch?.id ?? null,
            insurer_id: insurer.id,
            handler_id: handler?.id ?? null,
            claim_no: claimNo,
            date_of_loss: lossDate,
            state_id: state?.id ?? null,
            place_of_loss: optionalText(input.place_of_loss),
            insured_name: optionalText(input.insured_name),
            insurer_comment: input.insurer_comment.trim(),
            vehicle_no: vehicleNo,
            vehicle_no_normalised: vehicleNo === null ? null : vehicleNo.toLowerCase().replace(/\s/g, ''),
            // V3's "Date of Assignment" is the firm's receipt date for an organic file; keep both in step.
            received_at: assignmentDate,
            insurer_assigned_at: assignmentDate,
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
              claim_no: claimNo,
              department_id: Number(department.id),
              insurer_id: Number(insurer.id),
              branch_id: branch === null ? null : Number(branch.id),
              file_classification_id: classification === null ? null : Number(classification.id),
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
          departmentName: department.name,
          classificationCode: classification?.code ?? null,
          branchCode: branch?.code ?? null,
        }),
      };
    },
  };
}
