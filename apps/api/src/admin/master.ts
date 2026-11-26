import {
  AdminBranchCreateSchema,
  AdminBranchUpdateSchema,
  AdminClassificationCreateSchema,
  AdminClassificationUpdateSchema,
  AdminDepartmentCreateSchema,
  AdminDepartmentUpdateSchema,
  AdminDistrictCreateSchema,
  AdminDistrictUpdateSchema,
  AdminDocumentTypeCreateSchema,
  AdminDocumentTypeUpdateSchema,
  AdminHandlerCreateSchema,
  AdminHandlerUpdateSchema,
  AdminInsurerCreateSchema,
  AdminInsurerUpdateSchema,
  AdminStateCreateSchema,
  AdminStateUpdateSchema,
  AdminTatThresholdCreateSchema,
  AdminTatThresholdUpdateSchema,
  tatWindowProblem,
} from '@aasb/contracts';

import { AppError } from '../http/errors.js';

import { recordAdminAudit } from './audit.js';

import type { AuthContext } from '../auth/context.js';
import type { Prisma, PrismaClient } from '../generated/prisma/client.js';
import type { AdminAuditAction } from './audit.js';
import type { AdminRequestContext } from './users.js';
import type {
  AdminMasterDetail,
  AdminMasterEntity,
  AdminMasterListQuery,
  AdminMasterPage,
  AdminMasterReference,
  AdminMasterRow,
  AdminMasterUsage,
} from '@aasb/contracts';
import type { Logger } from 'pino';
import type { z } from 'zod';

/**
 * ADM-2 master data. One service covers the nine reference tables because their lifecycle is identical: list with real
 * usage counts, create, edit and deactivate. Codes are unique per scope, no row is ever hard-deleted, and every mutation
 * writes the same `audit_event` as user management.
 *
 * TAT thresholds are the exception: they are effective-dated, so "deactivate" closes `effective_to` and the service
 * rejects overlapping windows for the same insurer × classification.
 */

export type AdminMasterService = {
  list(auth: AuthContext, entity: AdminMasterEntity, query: AdminMasterListQuery): Promise<AdminMasterPage>;
  detail(auth: AuthContext, entity: AdminMasterEntity, id: bigint): Promise<AdminMasterDetail>;
  create(
    auth: AuthContext,
    entity: AdminMasterEntity,
    body: unknown,
    context: AdminRequestContext,
  ): Promise<AdminMasterDetail>;
  update(
    auth: AuthContext,
    entity: AdminMasterEntity,
    id: bigint,
    body: unknown,
    context: AdminRequestContext,
  ): Promise<AdminMasterDetail>;
  reference(auth: AuthContext): Promise<AdminMasterReference>;
};

const BRANCH_SELECT = {
  id: true,
  code: true,
  name: true,
  is_active: true,
  created_at: true,
  updated_at: true,
  _count: { select: { user_branches: true, casefiles: true, assignments: true } },
} satisfies Prisma.BranchSelect;

const DEPARTMENT_SELECT = {
  id: true,
  code: true,
  name: true,
  description: true,
  is_active: true,
  created_at: true,
  updated_at: true,
  _count: { select: { classifications: true, handlers: true, user_departments: true, casefiles: true } },
} satisfies Prisma.DepartmentSelect;

const CLASSIFICATION_SELECT = {
  id: true,
  department_id: true,
  code: true,
  description: true,
  is_active: true,
  created_at: true,
  updated_at: true,
  department: { select: { id: true, code: true, name: true } },
  _count: { select: { casefiles: true, tat_thresholds: true } },
} satisfies Prisma.FileClassificationSelect;

const STATE_SELECT = {
  id: true,
  code: true,
  name: true,
  is_active: true,
  created_at: true,
  updated_at: true,
  _count: { select: { districts: true, casefiles: true } },
} satisfies Prisma.StateSelect;

const DISTRICT_SELECT = {
  id: true,
  state_id: true,
  code: true,
  name: true,
  is_active: true,
  created_at: true,
  updated_at: true,
  state: { select: { id: true, code: true, name: true } },
  _count: { select: { casefiles: true } },
} satisfies Prisma.DistrictSelect;

const INSURER_SELECT = {
  id: true,
  code: true,
  name: true,
  former_name: true,
  address_line_1: true,
  address_line_2: true,
  address_line_3: true,
  is_active: true,
  created_at: true,
  updated_at: true,
  _count: { select: { handlers: true, tat_thresholds: true, casefiles: true } },
} satisfies Prisma.InsurerSelect;

const HANDLER_SELECT = {
  id: true,
  insurer_id: true,
  department_id: true,
  name: true,
  office_phone: true,
  mobile: true,
  email: true,
  is_active: true,
  created_at: true,
  updated_at: true,
  insurer: { select: { id: true, code: true, name: true } },
  department: { select: { id: true, code: true, name: true } },
  _count: { select: { casefiles: true } },
} satisfies Prisma.HandlerSelect;

const TAT_SELECT = {
  id: true,
  insurer_id: true,
  file_classification_id: true,
  alert_days: true,
  max_days: true,
  effective_from: true,
  effective_to: true,
  created_at: true,
  updated_at: true,
  insurer: { select: { id: true, code: true, name: true } },
  file_classification: {
    select: { id: true, code: true, description: true, department: { select: { id: true, code: true, name: true } } },
  },
} satisfies Prisma.TatThresholdSelect;

const DOCUMENT_TYPE_SELECT = {
  id: true,
  code: true,
  name_en: true,
  name_ms: true,
  is_active: true,
  created_at: true,
  updated_at: true,
  _count: { select: { documents: true } },
} satisfies Prisma.DocumentTypeSelect;

type BranchRow = Prisma.BranchGetPayload<{ select: typeof BRANCH_SELECT }>;
type DepartmentRow = Prisma.DepartmentGetPayload<{ select: typeof DEPARTMENT_SELECT }>;
type ClassificationRow = Prisma.FileClassificationGetPayload<{ select: typeof CLASSIFICATION_SELECT }>;
type StateRow = Prisma.StateGetPayload<{ select: typeof STATE_SELECT }>;
type DistrictRow = Prisma.DistrictGetPayload<{ select: typeof DISTRICT_SELECT }>;
type InsurerRow = Prisma.InsurerGetPayload<{ select: typeof INSURER_SELECT }>;
type HandlerRow = Prisma.HandlerGetPayload<{ select: typeof HANDLER_SELECT }>;
type TatRow = Prisma.TatThresholdGetPayload<{ select: typeof TAT_SELECT }>;
type DocumentTypeRow = Prisma.DocumentTypeGetPayload<{ select: typeof DOCUMENT_TYPE_SELECT }>;

type BranchCreate = z.infer<typeof AdminBranchCreateSchema>;
type BranchUpdate = z.infer<typeof AdminBranchUpdateSchema>;
type DepartmentCreate = z.infer<typeof AdminDepartmentCreateSchema>;
type DepartmentUpdate = z.infer<typeof AdminDepartmentUpdateSchema>;
type ClassificationCreate = z.infer<typeof AdminClassificationCreateSchema>;
type ClassificationUpdate = z.infer<typeof AdminClassificationUpdateSchema>;
type StateCreate = z.infer<typeof AdminStateCreateSchema>;
type StateUpdate = z.infer<typeof AdminStateUpdateSchema>;
type DistrictCreate = z.infer<typeof AdminDistrictCreateSchema>;
type DistrictUpdate = z.infer<typeof AdminDistrictUpdateSchema>;
type InsurerCreate = z.infer<typeof AdminInsurerCreateSchema>;
type InsurerUpdate = z.infer<typeof AdminInsurerUpdateSchema>;
type HandlerCreate = z.infer<typeof AdminHandlerCreateSchema>;
type HandlerUpdate = z.infer<typeof AdminHandlerUpdateSchema>;
type TatCreate = z.infer<typeof AdminTatThresholdCreateSchema>;
type TatUpdate = z.infer<typeof AdminTatThresholdUpdateSchema>;
type DocumentTypeCreate = z.infer<typeof AdminDocumentTypeCreateSchema>;
type DocumentTypeUpdate = z.infer<typeof AdminDocumentTypeUpdateSchema>;

function usage(label: string, count: number): AdminMasterUsage {
  return { label, count };
}

function dateOnly(value: Date | null): string | null {
  return value === null ? null : value.toISOString().slice(0, 10);
}

function businessDate(value: string): Date {
  return new Date(`${value}T00:00:00.000Z`);
}

function todayInKualaLumpur(): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kuala_Lumpur',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

function parseSort(sort: string | undefined, fallback: string): { key: string; descending: boolean } {
  const raw = sort ?? fallback;
  const descending = raw.startsWith('-');
  return { key: descending ? raw.slice(1) : raw, descending };
}

function direction(descending: boolean): 'asc' | 'desc' {
  return descending ? 'desc' : 'asc';
}

function codedLabel(code: string, name: string): string {
  return `${code} · ${name}`;
}

function emptyDetail(
  row: { id: bigint; created_at: Date; updated_at: Date },
  entity: AdminMasterEntity,
  isActive: boolean,
): AdminMasterDetail {
  return {
    id: Number(row.id),
    entity,
    code: null,
    name: '',
    is_active: isActive,
    description: null,
    former_name: null,
    address_line_1: null,
    address_line_2: null,
    address_line_3: null,
    office_phone: null,
    mobile: null,
    email: null,
    name_en: null,
    name_ms: null,
    department_id: null,
    state_id: null,
    insurer_id: null,
    file_classification_id: null,
    alert_days: null,
    max_days: null,
    effective_from: null,
    effective_to: null,
    created_at: row.created_at.toISOString(),
    updated_at: row.updated_at.toISOString(),
  };
}

function branchDetail(row: BranchRow): AdminMasterDetail {
  return { ...emptyDetail(row, 'branch', row.is_active), code: row.code, name: row.name };
}

function departmentDetail(row: DepartmentRow): AdminMasterDetail {
  return {
    ...emptyDetail(row, 'department', row.is_active),
    code: row.code,
    name: row.name,
    description: row.description,
  };
}

function classificationDetail(row: ClassificationRow): AdminMasterDetail {
  return {
    ...emptyDetail(row, 'classification', row.is_active),
    code: row.code,
    name: row.description ?? row.code,
    description: row.description,
    department_id: Number(row.department_id),
  };
}

function stateDetail(row: StateRow): AdminMasterDetail {
  return { ...emptyDetail(row, 'state', row.is_active), code: row.code, name: row.name };
}

function districtDetail(row: DistrictRow): AdminMasterDetail {
  return {
    ...emptyDetail(row, 'district', row.is_active),
    code: row.code,
    name: row.name,
    state_id: Number(row.state_id),
  };
}

function insurerDetail(row: InsurerRow): AdminMasterDetail {
  return {
    ...emptyDetail(row, 'insurer', row.is_active),
    code: row.code,
    name: row.name,
    former_name: row.former_name,
    address_line_1: row.address_line_1,
    address_line_2: row.address_line_2,
    address_line_3: row.address_line_3,
  };
}

function handlerDetail(row: HandlerRow): AdminMasterDetail {
  return {
    ...emptyDetail(row, 'handler', row.is_active),
    name: row.name,
    office_phone: row.office_phone,
    mobile: row.mobile,
    email: row.email,
    insurer_id: Number(row.insurer_id),
    department_id: row.department_id === null ? null : Number(row.department_id),
  };
}

function tatDetail(row: TatRow): AdminMasterDetail {
  const description = row.file_classification.description;
  return {
    ...emptyDetail(row, 'tat-threshold', row.effective_to === null),
    name: description === null ? row.file_classification.code : `${row.file_classification.code} — ${description}`,
    insurer_id: Number(row.insurer_id),
    file_classification_id: Number(row.file_classification_id),
    alert_days: row.alert_days,
    max_days: row.max_days,
    effective_from: dateOnly(row.effective_from),
    effective_to: dateOnly(row.effective_to),
  };
}

function documentTypeDetail(row: DocumentTypeRow): AdminMasterDetail {
  return {
    ...emptyDetail(row, 'document-type', row.is_active),
    code: row.code,
    name: row.name_en,
    name_en: row.name_en,
    name_ms: row.name_ms,
  };
}

function branchRow(row: BranchRow): AdminMasterRow {
  return {
    entity: 'branch',
    id: Number(row.id),
    code: row.code,
    name: row.name,
    parent: null,
    secondary: null,
    is_active: row.is_active,
    usage: [
      usage('users', row._count.user_branches),
      usage('files', row._count.casefiles),
      usage('assignments', row._count.assignments),
    ],
    updated_at: row.updated_at.toISOString(),
  };
}

function departmentRow(row: DepartmentRow): AdminMasterRow {
  return {
    entity: 'department',
    id: Number(row.id),
    code: row.code,
    name: row.name,
    parent: null,
    secondary: row.description,
    is_active: row.is_active,
    usage: [
      usage('classifications', row._count.classifications),
      usage('handlers', row._count.handlers),
      usage('users', row._count.user_departments),
      usage('files', row._count.casefiles),
    ],
    updated_at: row.updated_at.toISOString(),
  };
}

function classificationRow(row: ClassificationRow): AdminMasterRow {
  return {
    entity: 'classification',
    id: Number(row.id),
    code: row.code,
    name: row.description ?? row.code,
    parent: codedLabel(row.department.code, row.department.name),
    secondary: null,
    is_active: row.is_active,
    usage: [usage('files', row._count.casefiles), usage('TAT rules', row._count.tat_thresholds)],
    updated_at: row.updated_at.toISOString(),
  };
}

function stateRow(row: StateRow): AdminMasterRow {
  return {
    entity: 'state',
    id: Number(row.id),
    code: row.code,
    name: row.name,
    parent: null,
    secondary: null,
    is_active: row.is_active,
    usage: [usage('districts', row._count.districts), usage('files', row._count.casefiles)],
    updated_at: row.updated_at.toISOString(),
  };
}

function districtRow(row: DistrictRow): AdminMasterRow {
  return {
    entity: 'district',
    id: Number(row.id),
    code: row.code,
    name: row.name,
    parent: codedLabel(row.state.code, row.state.name),
    secondary: null,
    is_active: row.is_active,
    usage: [usage('files', row._count.casefiles)],
    updated_at: row.updated_at.toISOString(),
  };
}

function insurerRow(row: InsurerRow): AdminMasterRow {
  return {
    entity: 'insurer',
    id: Number(row.id),
    code: row.code,
    name: row.name,
    parent: null,
    secondary: row.former_name,
    is_active: row.is_active,
    usage: [
      usage('handlers', row._count.handlers),
      usage('TAT rules', row._count.tat_thresholds),
      usage('files', row._count.casefiles),
    ],
    updated_at: row.updated_at.toISOString(),
  };
}

function handlerRow(row: HandlerRow): AdminMasterRow {
  return {
    entity: 'handler',
    id: Number(row.id),
    code: null,
    name: row.name,
    parent: codedLabel(row.insurer.code, row.insurer.name),
    secondary: row.email ?? row.office_phone ?? row.mobile,
    is_active: row.is_active,
    usage: [usage('files', row._count.casefiles)],
    updated_at: row.updated_at.toISOString(),
  };
}

function tatRow(row: TatRow): AdminMasterRow {
  const description = row.file_classification.description;
  const from = dateOnly(row.effective_from) ?? '';
  const to = dateOnly(row.effective_to);
  return {
    entity: 'tat-threshold',
    id: Number(row.id),
    code: null,
    name: description === null ? row.file_classification.code : `${row.file_classification.code} — ${description}`,
    parent: codedLabel(row.insurer.code, row.insurer.name),
    secondary: `Alert ${String(row.alert_days)}d · Max ${String(row.max_days)}d · ${from} → ${to ?? 'open'}`,
    is_active: row.effective_to === null,
    usage: [],
    updated_at: row.updated_at.toISOString(),
  };
}

function documentTypeRow(row: DocumentTypeRow): AdminMasterRow {
  return {
    entity: 'document-type',
    id: Number(row.id),
    code: row.code,
    name: row.name_en,
    parent: null,
    secondary: row.name_ms,
    is_active: row.is_active,
    usage: [usage('documents', row._count.documents)],
    updated_at: row.updated_at.toISOString(),
  };
}

function auditSummary(detail: AdminMasterDetail): Record<string, unknown> {
  const { created_at: _createdAt, updated_at: _updatedAt, ...rest } = detail;
  return rest;
}

export function createAdminMasterService(prisma: PrismaClient, logger: Logger): AdminMasterService {
  function pageMeta(query: AdminMasterListQuery, total: number): AdminMasterPage['meta'] {
    return { page: query.page, page_size: query.page_size, total };
  }

  function slice(query: AdminMasterListQuery): { skip: number; take: number } {
    return { skip: (query.page - 1) * query.page_size, take: query.page_size };
  }

  async function writeAudit(
    auth: AuthContext,
    context: AdminRequestContext,
    action: AdminAuditAction,
    entity: AdminMasterEntity,
    entityId: bigint,
    before: Record<string, unknown> | undefined,
    after: Record<string, unknown> | undefined,
  ): Promise<void> {
    await recordAdminAudit(prisma, logger, {
      tenant_id: auth.tenant_id,
      actor_user_id: auth.user_id,
      action,
      entity_type: entity,
      entity_id: entityId,
      ip: context.ip,
      user_agent: context.user_agent,
      ...(before ? { before } : {}),
      ...(after ? { after } : {}),
    });
  }

  async function requireBranch(tenantId: bigint, id: bigint): Promise<BranchRow> {
    const row = await prisma.branch.findFirst({
      where: { id, tenant_id: tenantId, deleted_at: null },
      select: BRANCH_SELECT,
    });
    if (!row) throw AppError.notFound('Branch not found');
    return row;
  }

  async function requireDepartment(tenantId: bigint, id: bigint): Promise<DepartmentRow> {
    const row = await prisma.department.findFirst({
      where: { id, tenant_id: tenantId, deleted_at: null },
      select: DEPARTMENT_SELECT,
    });
    if (!row) throw AppError.notFound('Department not found');
    return row;
  }

  async function requireClassification(tenantId: bigint, id: bigint): Promise<ClassificationRow> {
    const row = await prisma.fileClassification.findFirst({
      where: { id, department: { tenant_id: tenantId, deleted_at: null } },
      select: CLASSIFICATION_SELECT,
    });
    if (!row) throw AppError.notFound('File classification not found');
    return row;
  }

  async function requireState(tenantId: bigint, id: bigint): Promise<StateRow> {
    const row = await prisma.state.findFirst({ where: { id, tenant_id: tenantId }, select: STATE_SELECT });
    if (!row) throw AppError.notFound('State not found');
    return row;
  }

  async function requireDistrict(tenantId: bigint, id: bigint): Promise<DistrictRow> {
    const row = await prisma.district.findFirst({
      where: { id, state: { tenant_id: tenantId } },
      select: DISTRICT_SELECT,
    });
    if (!row) throw AppError.notFound('District not found');
    return row;
  }

  async function requireInsurer(tenantId: bigint, id: bigint): Promise<InsurerRow> {
    const row = await prisma.insurer.findFirst({
      where: { id, tenant_id: tenantId, deleted_at: null },
      select: INSURER_SELECT,
    });
    if (!row) throw AppError.notFound('Insurer not found');
    return row;
  }

  async function requireHandler(tenantId: bigint, id: bigint): Promise<HandlerRow> {
    const row = await prisma.handler.findFirst({
      where: { id, insurer: { tenant_id: tenantId, deleted_at: null } },
      select: HANDLER_SELECT,
    });
    if (!row) throw AppError.notFound('Handler not found');
    return row;
  }

  async function requireTat(tenantId: bigint, id: bigint): Promise<TatRow> {
    const row = await prisma.tatThreshold.findFirst({ where: { id, tenant_id: tenantId }, select: TAT_SELECT });
    if (!row) throw AppError.notFound('TAT threshold not found');
    return row;
  }

  async function requireDocumentType(tenantId: bigint, id: bigint): Promise<DocumentTypeRow> {
    const row = await prisma.documentType.findFirst({
      where: { id, tenant_id: tenantId },
      select: DOCUMENT_TYPE_SELECT,
    });
    if (!row) throw AppError.notFound('Document type not found');
    return row;
  }

  async function assertBranchCodeFree(tenantId: bigint, code: string, excludeId: bigint | null): Promise<void> {
    const clash = await prisma.branch.findFirst({
      where: { tenant_id: tenantId, code, ...(excludeId === null ? {} : { id: { not: excludeId } }) },
      select: { id: true },
    });
    if (clash) throw new AppError('DUPLICATE', 'A branch with this code already exists');
  }

  async function assertDepartmentCodeFree(tenantId: bigint, code: string, excludeId: bigint | null): Promise<void> {
    const clash = await prisma.department.findFirst({
      where: { tenant_id: tenantId, code, ...(excludeId === null ? {} : { id: { not: excludeId } }) },
      select: { id: true },
    });
    if (clash) throw new AppError('DUPLICATE', 'A department with this code already exists');
  }

  async function assertClassificationCodeFree(
    departmentId: bigint,
    code: string,
    excludeId: bigint | null,
  ): Promise<void> {
    const clash = await prisma.fileClassification.findFirst({
      where: { department_id: departmentId, code, ...(excludeId === null ? {} : { id: { not: excludeId } }) },
      select: { id: true },
    });
    if (clash) throw new AppError('DUPLICATE', 'This classification code already exists in the department');
  }

  async function assertStateCodeFree(tenantId: bigint, code: string, excludeId: bigint | null): Promise<void> {
    const clash = await prisma.state.findFirst({
      where: { tenant_id: tenantId, code, ...(excludeId === null ? {} : { id: { not: excludeId } }) },
      select: { id: true },
    });
    if (clash) throw new AppError('DUPLICATE', 'A state with this code already exists');
  }

  async function assertDistrictCodeFree(stateId: bigint, code: string, excludeId: bigint | null): Promise<void> {
    const clash = await prisma.district.findFirst({
      where: { state_id: stateId, code, ...(excludeId === null ? {} : { id: { not: excludeId } }) },
      select: { id: true },
    });
    if (clash) throw new AppError('DUPLICATE', 'This district code already exists in the state');
  }

  async function assertInsurerCodeFree(tenantId: bigint, code: string, excludeId: bigint | null): Promise<void> {
    const clash = await prisma.insurer.findFirst({
      where: { tenant_id: tenantId, code, ...(excludeId === null ? {} : { id: { not: excludeId } }) },
      select: { id: true },
    });
    if (clash) throw new AppError('DUPLICATE', 'An insurer with this code already exists');
  }

  async function assertDocumentTypeCodeFree(tenantId: bigint, code: string, excludeId: bigint | null): Promise<void> {
    const clash = await prisma.documentType.findFirst({
      where: { tenant_id: tenantId, code, ...(excludeId === null ? {} : { id: { not: excludeId } }) },
      select: { id: true },
    });
    if (clash) throw new AppError('DUPLICATE', 'A document type with this code already exists');
  }

  async function resolveOptionalDepartment(tenantId: bigint, value: number | null | undefined): Promise<bigint | null> {
    if (value === null || value === undefined) return null;
    await requireDepartment(tenantId, BigInt(value));
    return BigInt(value);
  }

  async function assertTatWindowOpen(
    tenantId: bigint,
    input: {
      insurer_id: number;
      file_classification_id: number;
      effective_from: string;
      effective_to: string | null;
    },
    excludeId: bigint | null,
  ): Promise<void> {
    const from = businessDate(input.effective_from);
    const to = input.effective_to === null ? null : businessDate(input.effective_to);
    const overlap = await prisma.tatThreshold.findFirst({
      where: {
        tenant_id: tenantId,
        insurer_id: BigInt(input.insurer_id),
        file_classification_id: BigInt(input.file_classification_id),
        ...(excludeId === null ? {} : { id: { not: excludeId } }),
        AND: [
          ...(to === null ? [] : [{ effective_from: { lte: to } }]),
          { OR: [{ effective_to: null }, { effective_to: { gte: from } }] },
        ],
      },
      select: { id: true },
    });
    if (overlap) {
      throw AppError.businessRule('These dates overlap an existing TAT threshold for this insurer and classification');
    }
  }

  async function createBranch(
    auth: AuthContext,
    input: BranchCreate,
    context: AdminRequestContext,
  ): Promise<AdminMasterDetail> {
    await assertBranchCodeFree(auth.tenant_id, input.code, null);
    const row = await prisma.branch.create({
      data: { tenant_id: auth.tenant_id, code: input.code, name: input.name },
      select: BRANCH_SELECT,
    });
    const detail = branchDetail(row);
    await writeAudit(auth, context, 'ADMIN_MASTER_CREATED', 'branch', row.id, undefined, auditSummary(detail));
    return detail;
  }

  async function updateBranch(
    auth: AuthContext,
    id: bigint,
    patch: BranchUpdate,
    context: AdminRequestContext,
  ): Promise<AdminMasterDetail> {
    const current = await requireBranch(auth.tenant_id, id);
    if (patch.code !== undefined) await assertBranchCodeFree(auth.tenant_id, patch.code, id);
    const data: Prisma.BranchUpdateInput = {};
    if (patch.code !== undefined) data.code = patch.code;
    if (patch.name !== undefined) data.name = patch.name;
    if (patch.is_active !== undefined) data.is_active = patch.is_active;

    const row = await prisma.branch.update({ where: { id }, data, select: BRANCH_SELECT });
    const detail = branchDetail(row);
    const action: AdminAuditAction =
      patch.is_active === false && current.is_active
        ? 'ADMIN_MASTER_DEACTIVATED'
        : patch.is_active === true && !current.is_active
          ? 'ADMIN_MASTER_REACTIVATED'
          : 'ADMIN_MASTER_UPDATED';
    await writeAudit(auth, context, action, 'branch', id, auditSummary(branchDetail(current)), auditSummary(detail));
    return detail;
  }

  async function createDepartment(
    auth: AuthContext,
    input: DepartmentCreate,
    context: AdminRequestContext,
  ): Promise<AdminMasterDetail> {
    await assertDepartmentCodeFree(auth.tenant_id, input.code, null);
    const row = await prisma.department.create({
      data: {
        tenant_id: auth.tenant_id,
        code: input.code,
        name: input.name,
        description: input.description ?? null,
      },
      select: DEPARTMENT_SELECT,
    });
    const detail = departmentDetail(row);
    await writeAudit(auth, context, 'ADMIN_MASTER_CREATED', 'department', row.id, undefined, auditSummary(detail));
    return detail;
  }

  async function updateDepartment(
    auth: AuthContext,
    id: bigint,
    patch: DepartmentUpdate,
    context: AdminRequestContext,
  ): Promise<AdminMasterDetail> {
    const current = await requireDepartment(auth.tenant_id, id);
    if (patch.code !== undefined) await assertDepartmentCodeFree(auth.tenant_id, patch.code, id);
    const data: Prisma.DepartmentUpdateInput = {};
    if (patch.code !== undefined) data.code = patch.code;
    if (patch.name !== undefined) data.name = patch.name;
    if (patch.description !== undefined) data.description = patch.description;
    if (patch.is_active !== undefined) data.is_active = patch.is_active;

    const row = await prisma.department.update({ where: { id }, data, select: DEPARTMENT_SELECT });
    const detail = departmentDetail(row);
    const action: AdminAuditAction =
      patch.is_active === false && current.is_active
        ? 'ADMIN_MASTER_DEACTIVATED'
        : patch.is_active === true && !current.is_active
          ? 'ADMIN_MASTER_REACTIVATED'
          : 'ADMIN_MASTER_UPDATED';
    await writeAudit(
      auth,
      context,
      action,
      'department',
      id,
      auditSummary(departmentDetail(current)),
      auditSummary(detail),
    );
    return detail;
  }

  async function createClassification(
    auth: AuthContext,
    input: ClassificationCreate,
    context: AdminRequestContext,
  ): Promise<AdminMasterDetail> {
    await requireDepartment(auth.tenant_id, BigInt(input.department_id));
    await assertClassificationCodeFree(BigInt(input.department_id), input.code, null);
    const row = await prisma.fileClassification.create({
      data: {
        department_id: BigInt(input.department_id),
        code: input.code,
        description: input.description ?? null,
      },
      select: CLASSIFICATION_SELECT,
    });
    const detail = classificationDetail(row);
    await writeAudit(auth, context, 'ADMIN_MASTER_CREATED', 'classification', row.id, undefined, auditSummary(detail));
    return detail;
  }

  async function updateClassification(
    auth: AuthContext,
    id: bigint,
    patch: ClassificationUpdate,
    context: AdminRequestContext,
  ): Promise<AdminMasterDetail> {
    const current = await requireClassification(auth.tenant_id, id);
    const departmentId = patch.department_id === undefined ? current.department_id : BigInt(patch.department_id);
    if (patch.department_id !== undefined) await requireDepartment(auth.tenant_id, departmentId);
    if (patch.code !== undefined) await assertClassificationCodeFree(departmentId, patch.code, id);

    const data: Prisma.FileClassificationUncheckedUpdateInput = {};
    if (patch.department_id !== undefined) data.department_id = departmentId;
    if (patch.code !== undefined) data.code = patch.code;
    if (patch.description !== undefined) data.description = patch.description;
    if (patch.is_active !== undefined) data.is_active = patch.is_active;

    const row = await prisma.fileClassification.update({ where: { id }, data, select: CLASSIFICATION_SELECT });
    const detail = classificationDetail(row);
    const action: AdminAuditAction =
      patch.is_active === false && current.is_active
        ? 'ADMIN_MASTER_DEACTIVATED'
        : patch.is_active === true && !current.is_active
          ? 'ADMIN_MASTER_REACTIVATED'
          : 'ADMIN_MASTER_UPDATED';
    await writeAudit(
      auth,
      context,
      action,
      'classification',
      id,
      auditSummary(classificationDetail(current)),
      auditSummary(detail),
    );
    return detail;
  }

  async function createState(
    auth: AuthContext,
    input: StateCreate,
    context: AdminRequestContext,
  ): Promise<AdminMasterDetail> {
    await assertStateCodeFree(auth.tenant_id, input.code, null);
    const row = await prisma.state.create({
      data: { tenant_id: auth.tenant_id, code: input.code, name: input.name },
      select: STATE_SELECT,
    });
    const detail = stateDetail(row);
    await writeAudit(auth, context, 'ADMIN_MASTER_CREATED', 'state', row.id, undefined, auditSummary(detail));
    return detail;
  }

  async function updateState(
    auth: AuthContext,
    id: bigint,
    patch: StateUpdate,
    context: AdminRequestContext,
  ): Promise<AdminMasterDetail> {
    const current = await requireState(auth.tenant_id, id);
    if (patch.code !== undefined) await assertStateCodeFree(auth.tenant_id, patch.code, id);
    const data: Prisma.StateUpdateInput = {};
    if (patch.code !== undefined) data.code = patch.code;
    if (patch.name !== undefined) data.name = patch.name;
    if (patch.is_active !== undefined) data.is_active = patch.is_active;

    const row = await prisma.state.update({ where: { id }, data, select: STATE_SELECT });
    const detail = stateDetail(row);
    const action: AdminAuditAction =
      patch.is_active === false && current.is_active
        ? 'ADMIN_MASTER_DEACTIVATED'
        : patch.is_active === true && !current.is_active
          ? 'ADMIN_MASTER_REACTIVATED'
          : 'ADMIN_MASTER_UPDATED';
    await writeAudit(auth, context, action, 'state', id, auditSummary(stateDetail(current)), auditSummary(detail));
    return detail;
  }

  async function createDistrict(
    auth: AuthContext,
    input: DistrictCreate,
    context: AdminRequestContext,
  ): Promise<AdminMasterDetail> {
    await requireState(auth.tenant_id, BigInt(input.state_id));
    await assertDistrictCodeFree(BigInt(input.state_id), input.code, null);
    const row = await prisma.district.create({
      data: { state_id: BigInt(input.state_id), code: input.code, name: input.name },
      select: DISTRICT_SELECT,
    });
    const detail = districtDetail(row);
    await writeAudit(auth, context, 'ADMIN_MASTER_CREATED', 'district', row.id, undefined, auditSummary(detail));
    return detail;
  }

  async function updateDistrict(
    auth: AuthContext,
    id: bigint,
    patch: DistrictUpdate,
    context: AdminRequestContext,
  ): Promise<AdminMasterDetail> {
    const current = await requireDistrict(auth.tenant_id, id);
    const stateId = patch.state_id === undefined ? current.state_id : BigInt(patch.state_id);
    if (patch.state_id !== undefined) await requireState(auth.tenant_id, stateId);
    if (patch.code !== undefined) await assertDistrictCodeFree(stateId, patch.code, id);

    const data: Prisma.DistrictUncheckedUpdateInput = {};
    if (patch.state_id !== undefined) data.state_id = stateId;
    if (patch.code !== undefined) data.code = patch.code;
    if (patch.name !== undefined) data.name = patch.name;
    if (patch.is_active !== undefined) data.is_active = patch.is_active;

    const row = await prisma.district.update({ where: { id }, data, select: DISTRICT_SELECT });
    const detail = districtDetail(row);
    const action: AdminAuditAction =
      patch.is_active === false && current.is_active
        ? 'ADMIN_MASTER_DEACTIVATED'
        : patch.is_active === true && !current.is_active
          ? 'ADMIN_MASTER_REACTIVATED'
          : 'ADMIN_MASTER_UPDATED';
    await writeAudit(
      auth,
      context,
      action,
      'district',
      id,
      auditSummary(districtDetail(current)),
      auditSummary(detail),
    );
    return detail;
  }

  async function createInsurer(
    auth: AuthContext,
    input: InsurerCreate,
    context: AdminRequestContext,
  ): Promise<AdminMasterDetail> {
    await assertInsurerCodeFree(auth.tenant_id, input.code, null);
    const row = await prisma.insurer.create({
      data: {
        tenant_id: auth.tenant_id,
        code: input.code,
        name: input.name,
        former_name: input.former_name ?? null,
        address_line_1: input.address_line_1 ?? null,
        address_line_2: input.address_line_2 ?? null,
        address_line_3: input.address_line_3 ?? null,
      },
      select: INSURER_SELECT,
    });
    const detail = insurerDetail(row);
    await writeAudit(auth, context, 'ADMIN_MASTER_CREATED', 'insurer', row.id, undefined, auditSummary(detail));
    return detail;
  }

  async function updateInsurer(
    auth: AuthContext,
    id: bigint,
    patch: InsurerUpdate,
    context: AdminRequestContext,
  ): Promise<AdminMasterDetail> {
    const current = await requireInsurer(auth.tenant_id, id);
    if (patch.code !== undefined) await assertInsurerCodeFree(auth.tenant_id, patch.code, id);
    const data: Prisma.InsurerUpdateInput = {};
    if (patch.code !== undefined) data.code = patch.code;
    if (patch.name !== undefined) data.name = patch.name;
    if (patch.former_name !== undefined) data.former_name = patch.former_name;
    if (patch.address_line_1 !== undefined) data.address_line_1 = patch.address_line_1;
    if (patch.address_line_2 !== undefined) data.address_line_2 = patch.address_line_2;
    if (patch.address_line_3 !== undefined) data.address_line_3 = patch.address_line_3;
    if (patch.is_active !== undefined) data.is_active = patch.is_active;

    const row = await prisma.insurer.update({ where: { id }, data, select: INSURER_SELECT });
    const detail = insurerDetail(row);
    const action: AdminAuditAction =
      patch.is_active === false && current.is_active
        ? 'ADMIN_MASTER_DEACTIVATED'
        : patch.is_active === true && !current.is_active
          ? 'ADMIN_MASTER_REACTIVATED'
          : 'ADMIN_MASTER_UPDATED';
    await writeAudit(auth, context, action, 'insurer', id, auditSummary(insurerDetail(current)), auditSummary(detail));
    return detail;
  }

  async function createHandler(
    auth: AuthContext,
    input: HandlerCreate,
    context: AdminRequestContext,
  ): Promise<AdminMasterDetail> {
    await requireInsurer(auth.tenant_id, BigInt(input.insurer_id));
    const departmentId = await resolveOptionalDepartment(auth.tenant_id, input.department_id);
    const row = await prisma.handler.create({
      data: {
        insurer_id: BigInt(input.insurer_id),
        department_id: departmentId,
        name: input.name,
        office_phone: input.office_phone ?? null,
        mobile: input.mobile ?? null,
        email: input.email ?? null,
      },
      select: HANDLER_SELECT,
    });
    const detail = handlerDetail(row);
    await writeAudit(auth, context, 'ADMIN_MASTER_CREATED', 'handler', row.id, undefined, auditSummary(detail));
    return detail;
  }

  async function updateHandler(
    auth: AuthContext,
    id: bigint,
    patch: HandlerUpdate,
    context: AdminRequestContext,
  ): Promise<AdminMasterDetail> {
    const current = await requireHandler(auth.tenant_id, id);
    if (patch.insurer_id !== undefined) await requireInsurer(auth.tenant_id, BigInt(patch.insurer_id));
    if (patch.department_id !== undefined) {
      await resolveOptionalDepartment(auth.tenant_id, patch.department_id);
    }
    const data: Prisma.HandlerUncheckedUpdateInput = {};
    if (patch.insurer_id !== undefined) data.insurer_id = BigInt(patch.insurer_id);
    if (patch.department_id !== undefined) {
      data.department_id = patch.department_id === null ? null : BigInt(patch.department_id);
    }
    if (patch.name !== undefined) data.name = patch.name;
    if (patch.office_phone !== undefined) data.office_phone = patch.office_phone;
    if (patch.mobile !== undefined) data.mobile = patch.mobile;
    if (patch.email !== undefined) data.email = patch.email;
    if (patch.is_active !== undefined) data.is_active = patch.is_active;

    const row = await prisma.handler.update({ where: { id }, data, select: HANDLER_SELECT });
    const detail = handlerDetail(row);
    const action: AdminAuditAction =
      patch.is_active === false && current.is_active
        ? 'ADMIN_MASTER_DEACTIVATED'
        : patch.is_active === true && !current.is_active
          ? 'ADMIN_MASTER_REACTIVATED'
          : 'ADMIN_MASTER_UPDATED';
    await writeAudit(auth, context, action, 'handler', id, auditSummary(handlerDetail(current)), auditSummary(detail));
    return detail;
  }

  async function createTat(
    auth: AuthContext,
    input: TatCreate,
    context: AdminRequestContext,
  ): Promise<AdminMasterDetail> {
    await requireInsurer(auth.tenant_id, BigInt(input.insurer_id));
    await requireClassification(auth.tenant_id, BigInt(input.file_classification_id));
    const window = {
      alert_days: input.alert_days,
      max_days: input.max_days,
      effective_from: input.effective_from,
      effective_to: input.effective_to ?? null,
    };
    const problem = tatWindowProblem(window);
    if (problem) throw AppError.businessRule(problem);
    await assertTatWindowOpen(
      auth.tenant_id,
      {
        insurer_id: input.insurer_id,
        file_classification_id: input.file_classification_id,
        effective_from: window.effective_from,
        effective_to: window.effective_to,
      },
      null,
    );

    const row = await prisma.tatThreshold.create({
      data: {
        tenant_id: auth.tenant_id,
        insurer_id: BigInt(input.insurer_id),
        file_classification_id: BigInt(input.file_classification_id),
        alert_days: input.alert_days,
        max_days: input.max_days,
        effective_from: businessDate(window.effective_from),
        effective_to: window.effective_to === null ? null : businessDate(window.effective_to),
      },
      select: TAT_SELECT,
    });
    const detail = tatDetail(row);
    await writeAudit(auth, context, 'ADMIN_MASTER_CREATED', 'tat-threshold', row.id, undefined, auditSummary(detail));
    return detail;
  }

  async function updateTat(
    auth: AuthContext,
    id: bigint,
    patch: TatUpdate,
    context: AdminRequestContext,
  ): Promise<AdminMasterDetail> {
    const current = await requireTat(auth.tenant_id, id);
    if (patch.insurer_id !== undefined) await requireInsurer(auth.tenant_id, BigInt(patch.insurer_id));
    if (patch.file_classification_id !== undefined) {
      await requireClassification(auth.tenant_id, BigInt(patch.file_classification_id));
    }
    if (patch.is_active !== undefined && patch.effective_to !== undefined) {
      throw AppError.businessRule('Choose either a status change or an end date, not both');
    }
    if (patch.is_active === false && current.effective_to !== null) {
      throw AppError.businessRule('This threshold is already closed');
    }
    if (patch.is_active === true && current.effective_to === null) {
      throw AppError.businessRule('This threshold is already open');
    }

    const currentFrom = dateOnly(current.effective_from) ?? todayInKualaLumpur();
    const currentTo = dateOnly(current.effective_to);
    const next = {
      insurer_id: patch.insurer_id ?? Number(current.insurer_id),
      file_classification_id: patch.file_classification_id ?? Number(current.file_classification_id),
      alert_days: patch.alert_days ?? current.alert_days,
      max_days: patch.max_days ?? current.max_days,
      effective_from: patch.effective_from ?? currentFrom,
      effective_to:
        patch.is_active === false
          ? currentFrom > todayInKualaLumpur()
            ? currentFrom
            : todayInKualaLumpur()
          : patch.is_active === true
            ? null
            : patch.effective_to !== undefined
              ? patch.effective_to
              : currentTo,
    };

    const problem = tatWindowProblem(next);
    if (problem) throw AppError.businessRule(problem);
    await assertTatWindowOpen(
      auth.tenant_id,
      {
        insurer_id: next.insurer_id,
        file_classification_id: next.file_classification_id,
        effective_from: next.effective_from,
        effective_to: next.effective_to,
      },
      id,
    );

    const row = await prisma.tatThreshold.update({
      where: { id },
      data: {
        insurer_id: BigInt(next.insurer_id),
        file_classification_id: BigInt(next.file_classification_id),
        alert_days: next.alert_days,
        max_days: next.max_days,
        effective_from: businessDate(next.effective_from),
        effective_to: next.effective_to === null ? null : businessDate(next.effective_to),
      },
      select: TAT_SELECT,
    });
    const detail = tatDetail(row);
    const wasActive = current.effective_to === null;
    const action: AdminAuditAction =
      patch.is_active === false && wasActive
        ? 'ADMIN_MASTER_DEACTIVATED'
        : patch.is_active === true && !wasActive
          ? 'ADMIN_MASTER_REACTIVATED'
          : 'ADMIN_MASTER_UPDATED';
    await writeAudit(
      auth,
      context,
      action,
      'tat-threshold',
      id,
      auditSummary(tatDetail(current)),
      auditSummary(detail),
    );
    return detail;
  }

  async function createDocumentType(
    auth: AuthContext,
    input: DocumentTypeCreate,
    context: AdminRequestContext,
  ): Promise<AdminMasterDetail> {
    await assertDocumentTypeCodeFree(auth.tenant_id, input.code, null);
    const row = await prisma.documentType.create({
      data: {
        tenant_id: auth.tenant_id,
        code: input.code,
        name_en: input.name_en,
        name_ms: input.name_ms ?? null,
      },
      select: DOCUMENT_TYPE_SELECT,
    });
    const detail = documentTypeDetail(row);
    await writeAudit(auth, context, 'ADMIN_MASTER_CREATED', 'document-type', row.id, undefined, auditSummary(detail));
    return detail;
  }

  async function updateDocumentType(
    auth: AuthContext,
    id: bigint,
    patch: DocumentTypeUpdate,
    context: AdminRequestContext,
  ): Promise<AdminMasterDetail> {
    const current = await requireDocumentType(auth.tenant_id, id);
    if (patch.code !== undefined) await assertDocumentTypeCodeFree(auth.tenant_id, patch.code, id);
    const data: Prisma.DocumentTypeUpdateInput = {};
    if (patch.code !== undefined) data.code = patch.code;
    if (patch.name_en !== undefined) data.name_en = patch.name_en;
    if (patch.name_ms !== undefined) data.name_ms = patch.name_ms;
    if (patch.is_active !== undefined) data.is_active = patch.is_active;

    const row = await prisma.documentType.update({ where: { id }, data, select: DOCUMENT_TYPE_SELECT });
    const detail = documentTypeDetail(row);
    const action: AdminAuditAction =
      patch.is_active === false && current.is_active
        ? 'ADMIN_MASTER_DEACTIVATED'
        : patch.is_active === true && !current.is_active
          ? 'ADMIN_MASTER_REACTIVATED'
          : 'ADMIN_MASTER_UPDATED';
    await writeAudit(
      auth,
      context,
      action,
      'document-type',
      id,
      auditSummary(documentTypeDetail(current)),
      auditSummary(detail),
    );
    return detail;
  }

  return {
    async list(auth, entity, query) {
      switch (entity) {
        case 'branch': {
          const where: Prisma.BranchWhereInput = { tenant_id: auth.tenant_id, deleted_at: null };
          if (query.q) where.OR = [{ code: { contains: query.q } }, { name: { contains: query.q } }];
          if (query.active !== undefined) where.is_active = query.active === 'true';
          const { key, descending } = parseSort(query.sort, 'code');
          const field =
            key === 'name' ? 'name' : key === 'active' ? 'is_active' : key === 'updated' ? 'updated_at' : 'code';
          const [total, rows] = await prisma.$transaction([
            prisma.branch.count({ where }),
            prisma.branch.findMany({
              where,
              select: BRANCH_SELECT,
              orderBy: [{ [field]: direction(descending) }, { id: 'asc' }],
              ...slice(query),
            }),
          ]);
          return { data: rows.map(branchRow), meta: pageMeta(query, total) };
        }

        case 'department': {
          const where: Prisma.DepartmentWhereInput = { tenant_id: auth.tenant_id, deleted_at: null };
          if (query.q) {
            where.OR = [
              { code: { contains: query.q } },
              { name: { contains: query.q } },
              { description: { contains: query.q } },
            ];
          }
          if (query.active !== undefined) where.is_active = query.active === 'true';
          const { key, descending } = parseSort(query.sort, 'code');
          const field =
            key === 'name' ? 'name' : key === 'active' ? 'is_active' : key === 'updated' ? 'updated_at' : 'code';
          const [total, rows] = await prisma.$transaction([
            prisma.department.count({ where }),
            prisma.department.findMany({
              where,
              select: DEPARTMENT_SELECT,
              orderBy: [{ [field]: direction(descending) }, { id: 'asc' }],
              ...slice(query),
            }),
          ]);
          return { data: rows.map(departmentRow), meta: pageMeta(query, total) };
        }

        case 'classification': {
          const where: Prisma.FileClassificationWhereInput = {
            department: { tenant_id: auth.tenant_id, deleted_at: null },
          };
          if (query.q) where.OR = [{ code: { contains: query.q } }, { description: { contains: query.q } }];
          if (query.active !== undefined) where.is_active = query.active === 'true';
          if (query.parent_id !== undefined) where.department_id = BigInt(query.parent_id);
          const { key, descending } = parseSort(query.sort, 'code');
          const field =
            key === 'name' ? 'description' : key === 'active' ? 'is_active' : key === 'updated' ? 'updated_at' : 'code';
          const [total, rows] = await prisma.$transaction([
            prisma.fileClassification.count({ where }),
            prisma.fileClassification.findMany({
              where,
              select: CLASSIFICATION_SELECT,
              orderBy: [{ [field]: direction(descending) }, { id: 'asc' }],
              ...slice(query),
            }),
          ]);
          return { data: rows.map(classificationRow), meta: pageMeta(query, total) };
        }

        case 'state': {
          const where: Prisma.StateWhereInput = { tenant_id: auth.tenant_id };
          if (query.q) where.OR = [{ code: { contains: query.q } }, { name: { contains: query.q } }];
          if (query.active !== undefined) where.is_active = query.active === 'true';
          const { key, descending } = parseSort(query.sort, 'name');
          const field =
            key === 'code' ? 'code' : key === 'active' ? 'is_active' : key === 'updated' ? 'updated_at' : 'name';
          const [total, rows] = await prisma.$transaction([
            prisma.state.count({ where }),
            prisma.state.findMany({
              where,
              select: STATE_SELECT,
              orderBy: [{ [field]: direction(descending) }, { id: 'asc' }],
              ...slice(query),
            }),
          ]);
          return { data: rows.map(stateRow), meta: pageMeta(query, total) };
        }

        case 'district': {
          const where: Prisma.DistrictWhereInput = { state: { tenant_id: auth.tenant_id } };
          if (query.q) where.OR = [{ code: { contains: query.q } }, { name: { contains: query.q } }];
          if (query.active !== undefined) where.is_active = query.active === 'true';
          if (query.parent_id !== undefined) where.state_id = BigInt(query.parent_id);
          const { key, descending } = parseSort(query.sort, 'code');
          const field =
            key === 'name' ? 'name' : key === 'active' ? 'is_active' : key === 'updated' ? 'updated_at' : 'code';
          const [total, rows] = await prisma.$transaction([
            prisma.district.count({ where }),
            prisma.district.findMany({
              where,
              select: DISTRICT_SELECT,
              orderBy: [{ [field]: direction(descending) }, { id: 'asc' }],
              ...slice(query),
            }),
          ]);
          return { data: rows.map(districtRow), meta: pageMeta(query, total) };
        }

        case 'insurer': {
          const where: Prisma.InsurerWhereInput = { tenant_id: auth.tenant_id, deleted_at: null };
          if (query.q) {
            where.OR = [
              { code: { contains: query.q } },
              { name: { contains: query.q } },
              { former_name: { contains: query.q } },
            ];
          }
          if (query.active !== undefined) where.is_active = query.active === 'true';
          const { key, descending } = parseSort(query.sort, 'name');
          const field =
            key === 'code' ? 'code' : key === 'active' ? 'is_active' : key === 'updated' ? 'updated_at' : 'name';
          const [total, rows] = await prisma.$transaction([
            prisma.insurer.count({ where }),
            prisma.insurer.findMany({
              where,
              select: INSURER_SELECT,
              orderBy: [{ [field]: direction(descending) }, { id: 'asc' }],
              ...slice(query),
            }),
          ]);
          return { data: rows.map(insurerRow), meta: pageMeta(query, total) };
        }

        case 'handler': {
          const where: Prisma.HandlerWhereInput = { insurer: { tenant_id: auth.tenant_id, deleted_at: null } };
          if (query.q) {
            where.OR = [
              { name: { contains: query.q } },
              { email: { contains: query.q } },
              { office_phone: { contains: query.q } },
              { mobile: { contains: query.q } },
            ];
          }
          if (query.active !== undefined) where.is_active = query.active === 'true';
          if (query.parent_id !== undefined) where.insurer_id = BigInt(query.parent_id);
          const { key, descending } = parseSort(query.sort, 'name');
          const field = key === 'active' ? 'is_active' : key === 'updated' ? 'updated_at' : 'name';
          const [total, rows] = await prisma.$transaction([
            prisma.handler.count({ where }),
            prisma.handler.findMany({
              where,
              select: HANDLER_SELECT,
              orderBy: [{ [field]: direction(descending) }, { id: 'asc' }],
              ...slice(query),
            }),
          ]);
          return { data: rows.map(handlerRow), meta: pageMeta(query, total) };
        }

        case 'tat-threshold': {
          const where: Prisma.TatThresholdWhereInput = { tenant_id: auth.tenant_id };
          if (query.q) {
            where.OR = [
              { insurer: { name: { contains: query.q } } },
              { insurer: { code: { contains: query.q } } },
              { file_classification: { code: { contains: query.q } } },
              { file_classification: { description: { contains: query.q } } },
            ];
          }
          if (query.active !== undefined) {
            where.effective_to = query.active === 'true' ? null : { not: null };
          }
          if (query.parent_id !== undefined) where.insurer_id = BigInt(query.parent_id);
          const { key, descending } = parseSort(query.sort, '-effective_from');
          const orderBy: Prisma.TatThresholdOrderByWithRelationInput[] =
            key === 'updated'
              ? [{ updated_at: direction(descending) }, { id: 'asc' }]
              : [{ effective_from: key === 'effective_from' ? direction(descending) : 'desc' }, { id: 'asc' }];
          const [total, rows] = await prisma.$transaction([
            prisma.tatThreshold.count({ where }),
            prisma.tatThreshold.findMany({ where, select: TAT_SELECT, orderBy, ...slice(query) }),
          ]);
          return { data: rows.map(tatRow), meta: pageMeta(query, total) };
        }

        case 'document-type': {
          const where: Prisma.DocumentTypeWhereInput = { tenant_id: auth.tenant_id };
          if (query.q) {
            where.OR = [
              { code: { contains: query.q } },
              { name_en: { contains: query.q } },
              { name_ms: { contains: query.q } },
            ];
          }
          if (query.active !== undefined) where.is_active = query.active === 'true';
          const { key, descending } = parseSort(query.sort, 'code');
          const field =
            key === 'name' ? 'name_en' : key === 'active' ? 'is_active' : key === 'updated' ? 'updated_at' : 'code';
          const [total, rows] = await prisma.$transaction([
            prisma.documentType.count({ where }),
            prisma.documentType.findMany({
              where,
              select: DOCUMENT_TYPE_SELECT,
              orderBy: [{ [field]: direction(descending) }, { id: 'asc' }],
              ...slice(query),
            }),
          ]);
          return { data: rows.map(documentTypeRow), meta: pageMeta(query, total) };
        }
      }
    },

    async detail(auth, entity, id) {
      switch (entity) {
        case 'branch':
          return branchDetail(await requireBranch(auth.tenant_id, id));
        case 'department':
          return departmentDetail(await requireDepartment(auth.tenant_id, id));
        case 'classification':
          return classificationDetail(await requireClassification(auth.tenant_id, id));
        case 'state':
          return stateDetail(await requireState(auth.tenant_id, id));
        case 'district':
          return districtDetail(await requireDistrict(auth.tenant_id, id));
        case 'insurer':
          return insurerDetail(await requireInsurer(auth.tenant_id, id));
        case 'handler':
          return handlerDetail(await requireHandler(auth.tenant_id, id));
        case 'tat-threshold':
          return tatDetail(await requireTat(auth.tenant_id, id));
        case 'document-type':
          return documentTypeDetail(await requireDocumentType(auth.tenant_id, id));
      }
    },

    async create(auth, entity, body, context) {
      switch (entity) {
        case 'branch':
          return createBranch(auth, AdminBranchCreateSchema.parse(body), context);
        case 'department':
          return createDepartment(auth, AdminDepartmentCreateSchema.parse(body), context);
        case 'classification':
          return createClassification(auth, AdminClassificationCreateSchema.parse(body), context);
        case 'state':
          return createState(auth, AdminStateCreateSchema.parse(body), context);
        case 'district':
          return createDistrict(auth, AdminDistrictCreateSchema.parse(body), context);
        case 'insurer':
          return createInsurer(auth, AdminInsurerCreateSchema.parse(body), context);
        case 'handler':
          return createHandler(auth, AdminHandlerCreateSchema.parse(body), context);
        case 'tat-threshold':
          return createTat(auth, AdminTatThresholdCreateSchema.parse(body), context);
        case 'document-type':
          return createDocumentType(auth, AdminDocumentTypeCreateSchema.parse(body), context);
      }
    },

    async update(auth, entity, id, body, context) {
      switch (entity) {
        case 'branch':
          return updateBranch(auth, id, AdminBranchUpdateSchema.parse(body), context);
        case 'department':
          return updateDepartment(auth, id, AdminDepartmentUpdateSchema.parse(body), context);
        case 'classification':
          return updateClassification(auth, id, AdminClassificationUpdateSchema.parse(body), context);
        case 'state':
          return updateState(auth, id, AdminStateUpdateSchema.parse(body), context);
        case 'district':
          return updateDistrict(auth, id, AdminDistrictUpdateSchema.parse(body), context);
        case 'insurer':
          return updateInsurer(auth, id, AdminInsurerUpdateSchema.parse(body), context);
        case 'handler':
          return updateHandler(auth, id, AdminHandlerUpdateSchema.parse(body), context);
        case 'tat-threshold':
          return updateTat(auth, id, AdminTatThresholdUpdateSchema.parse(body), context);
        case 'document-type':
          return updateDocumentType(auth, id, AdminDocumentTypeUpdateSchema.parse(body), context);
      }
    },

    async reference(auth) {
      const [departments, states, insurers, classifications] = await Promise.all([
        prisma.department.findMany({
          where: { tenant_id: auth.tenant_id, deleted_at: null },
          orderBy: { name: 'asc' },
          select: { id: true, code: true, name: true, is_active: true },
        }),
        prisma.state.findMany({
          where: { tenant_id: auth.tenant_id },
          orderBy: { name: 'asc' },
          select: { id: true, code: true, name: true, is_active: true },
        }),
        prisma.insurer.findMany({
          where: { tenant_id: auth.tenant_id, deleted_at: null },
          orderBy: { name: 'asc' },
          select: { id: true, code: true, name: true, is_active: true },
        }),
        prisma.fileClassification.findMany({
          where: { department: { tenant_id: auth.tenant_id, deleted_at: null } },
          orderBy: { code: 'asc' },
          select: { id: true, department_id: true, code: true, description: true, is_active: true },
        }),
      ]);

      return {
        departments: departments.map((row) => ({
          id: Number(row.id),
          code: row.code,
          name: row.name,
          is_active: row.is_active,
        })),
        states: states.map((row) => ({
          id: Number(row.id),
          code: row.code,
          name: row.name,
          is_active: row.is_active,
        })),
        insurers: insurers.map((row) => ({
          id: Number(row.id),
          code: row.code,
          name: row.name,
          is_active: row.is_active,
        })),
        classifications: classifications.map((row) => ({
          id: Number(row.id),
          department_id: Number(row.department_id),
          code: row.code,
          description: row.description,
          is_active: row.is_active,
        })),
      };
    },
  };
}
