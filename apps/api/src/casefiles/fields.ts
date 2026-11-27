import { AppError } from '../http/errors.js';

import type { AuthContext } from '../auth/context.js';
import type { PrismaClient } from '../generated/prisma/client.js';
import type { CasefileCreate } from '@aasb/contracts';

/**
 * The editable record fields shared by create, edit-with-assign and the transition payload. Keeping the reference
 * validation here means the Add Case dialog and the Assign branch dialog cannot disagree about what a valid
 * department/insurer/classification/handler combination is.
 */

export type CasefileFieldInput = CasefileCreate;

export type ResolvedCasefileFields = {
  data: {
    department_id: bigint;
    file_classification_id: bigint | null;
    branch_id: bigint | null;
    insurer_id: bigint;
    handler_id: bigint | null;
    claim_no: string;
    date_of_loss: Date;
    state_id: bigint | null;
    place_of_loss: string | null;
    insured_name: string | null;
    insurer_comment: string;
    vehicle_no: string | null;
    vehicle_no_normalised: string | null;
    received_at: Date;
    insurer_assigned_at: Date;
  };
  departmentName: string;
  classificationCode: string | null;
  branchCode: string | null;
};

function businessDate(value: string): Date {
  return new Date(`${value}T00:00:00.000Z`);
}

function optionalText(value: string | undefined): string | null {
  const trimmed = value?.trim() ?? '';
  return trimmed.length > 0 ? trimmed : null;
}

export async function resolveCasefileFields(
  prisma: PrismaClient,
  auth: AuthContext,
  input: CasefileFieldInput,
  options: { enforceBranchScope: boolean },
): Promise<ResolvedCasefileFields> {
  const branchId = input.branch_id === null || input.branch_id === undefined ? null : BigInt(input.branch_id);
  const classificationId =
    input.file_classification_id === null || input.file_classification_id === undefined
      ? null
      : BigInt(input.file_classification_id);
  const handlerId = input.handler_id === null || input.handler_id === undefined ? null : BigInt(input.handler_id);
  const stateId = input.state_id === null || input.state_id === undefined ? null : BigInt(input.state_id);

  if (options.enforceBranchScope) {
    const branchScoped =
      auth.permissions.includes('casefile.read.branch') && !auth.permissions.includes('casefile.read.all');
    if (branchScoped) {
      if (branchId === null) throw AppError.businessRule('Choose one of your branches');
      if (!auth.branch_ids.includes(branchId)) throw AppError.forbidden('That branch is outside your scope');
    }
  }

  const [department, insurer, classification, branch, handler, state] = await Promise.all([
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

  const vehicleNo = optionalText(input.vehicle_no);
  const assignmentDate = businessDate(input.date_of_assignment);

  return {
    data: {
      department_id: department.id,
      file_classification_id: classification?.id ?? null,
      branch_id: branch?.id ?? null,
      insurer_id: insurer.id,
      handler_id: handler?.id ?? null,
      claim_no: input.claim_no.trim(),
      date_of_loss: businessDate(input.date_of_loss),
      state_id: state?.id ?? null,
      place_of_loss: optionalText(input.place_of_loss),
      insured_name: optionalText(input.insured_name),
      insurer_comment: input.insurer_comment.trim(),
      vehicle_no: vehicleNo,
      vehicle_no_normalised: vehicleNo === null ? null : vehicleNo.toLowerCase().replace(/\s/g, ''),
      // V3's "Date of Assignment" is the firm's receipt date for an organic file; keep both in step.
      received_at: assignmentDate,
      insurer_assigned_at: assignmentDate,
    },
    departmentName: department.name,
    classificationCode: classification?.code ?? null,
    branchCode: branch?.code ?? null,
  };
}
