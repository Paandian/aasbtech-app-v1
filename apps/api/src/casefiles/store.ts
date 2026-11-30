import { FRAUD_STATUS_LABELS, LEGACY_STAGES, LEGACY_STAGE_MAP, legacyStageFor, PHASES } from '@aasb/contracts';

import { documentSelect, toDocument } from '../documents/store.js';
import { AppError } from '../http/errors.js';
import { casefileWhere, resolveCasefileScope } from '../scope/casefile-scope.js';

import { buildCasefileWorkbook, exportStageLabel, type ExportRow } from './excel.js';
import { loadTatRules, tatFor, type TatRule } from './tat.js';

import type { AuthContext } from '../auth/context.js';
import type { Prisma, PrismaClient } from '../generated/prisma/client.js';
import type {
  CasefileListQuery,
  CasefileDetail,
  CasefileListing,
  CasefileListingDimension,
  CasefileSearchDetail,
  CasefileStats,
  CasefileSummary,
  CasefileTatAttention,
  CasefileAssignment,
} from '@aasb/contracts';

/**
 * Read-only casefile access. Every query starts from the caller's scope (tenant + branch/assignment), never from a
 * request parameter, and returns the contract DTO — no Prisma object reaches a route.
 */

type FindManyArgs = NonNullable<Parameters<PrismaClient['casefile']['findMany']>[0]>;
type CasefileWhere = NonNullable<FindManyArgs['where']>;
type CasefileOrderBy = NonNullable<FindManyArgs['orderBy']>;

type DecimalLike = { toFixed(digits: number): string };

const money = (value: DecimalLike | null | undefined): string => (value ?? { toFixed: () => '0.00' }).toFixed(2);
const moneyOrNull = (value: DecimalLike | null | undefined): string | null => (value ? value.toFixed(2) : null);
const isoOrNull = (value: Date | null): string | null => (value ? value.toISOString() : null);
const dateOnly = (value: Date | null): string | null => (value ? value.toISOString().slice(0, 10) : null);

/** `TIME` comes back as a Date on 1970-01-01; the UI wants `HH:MM`. */
const timeOnly = (value: Date | null): string | null => (value ? value.toISOString().slice(11, 16) : null);

/**
 * Sort keys the client uses for the queue. The visible columns plus the DB-shaped names kept for other callers.
 * `stage` and `adjuster` are computed, so they are handled by the store rather than a Prisma orderBy.
 */
const STAGE_RANK = new Map<string, number>(LEGACY_STAGES.map((code, index) => [code, index]));
const PHASE_RANK = new Map<string, number>(PHASES.map((phase, index) => [phase.code, index]));

const ACTIVE_PHASES = PHASES.filter((phase) => !phase.is_archived).map((phase) => phase.code);
const ARCHIVED_PHASES = PHASES.filter((phase) => phase.is_archived).map((phase) => phase.code);

/** The row shape every list path shares, so the direct and computed sorts return the same DTO. */
const SUMMARY_SELECT = {
  id: true,
  created_at: true,
  phase: true,
  work_state: true,
  branch_id: true,
  department_id: true,
  file_classification_id: true,
  insurer_id: true,
  claim_no: true,
  vehicle_no: true,
  insured_name: true,
  received_at: true,
  insurer_assigned_at: true,
  invoiced_at: true,
  closed_at: true,
  cancelled_at: true,
  is_flagged: true,
  fraud_status: true,
  row_version: true,
  updated_at: true,
  branch: { select: { name: true, code: true } },
  department: { select: { name: true } },
  file_classification: { select: { code: true } },
  insurer: { select: { name: true } },
  assignments: {
    where: { role_type: 'ADJUSTER', ended_at: null },
    select: { user_id: true },
    take: 1,
  },
} as const;

type SummaryRow = Prisma.CasefileGetPayload<{ select: typeof SUMMARY_SELECT }>;

/** The V3 File Report columns need a few fields the list does not: handler, loss date and invoice values. */
const EXPORT_SELECT = {
  id: true,
  created_at: true,
  phase: true,
  work_state: true,
  received_at: true,
  insurer_assigned_at: true,
  date_of_loss: true,
  closed_at: true,
  cancelled_at: true,
  insurer_id: true,
  file_classification_id: true,
  claim_no: true,
  insured_name: true,
  vehicle_no: true,
  invoice_no: true,
  invoice_total: true,
  branch: { select: { name: true, code: true } },
  department: { select: { name: true } },
  file_classification: { select: { code: true } },
  insurer: { select: { name: true } },
  handler: { select: { name: true } },
  assignments: {
    where: { role_type: 'ADJUSTER', ended_at: null },
    select: { user_id: true },
    take: 1,
  },
} as const;

/**
 * The client-facing reference, exactly as V3 formatted it (`CaseDetail.vue`: `AA/{deptName}/{subRefCode}/{id}/{year}/{brCode}`).
 * The year is the creation year in Kuala Lumpur, not UTC — a file created on 1 January at 00:30 +08 is "26", not "25".
 */
export function buildReference(parts: {
  id: bigint;
  created_at: Date;
  departmentName: string | null;
  classificationCode: string | null;
  branchCode: string | null;
}): string {
  const year = String(new Date(parts.created_at.getTime() + 8 * 3600_000).getUTCFullYear()).slice(-2);
  return `AA/${parts.departmentName ?? ''}/${parts.classificationCode ?? ''}/${String(parts.id)}/${year}/${parts.branchCode ?? ''}`;
}

export function assertCanReadCasefiles(auth: AuthContext): void {
  if (!auth.permissions.some((permission) => permission.startsWith('casefile.read.'))) {
    throw AppError.forbidden('You do not have access to casefiles');
  }
}

type CasefileWhereOptions = {
  /** Detail-Search reads the whole tenant, deliberately bypassing the caller's row scope. */
  allScope?: boolean;
  /** Detail-Search searches active and archived files unless a status is chosen. */
  allPhases?: boolean;
};

export function buildCasefileWhere(
  auth: AuthContext,
  query: CasefileListQuery,
  adjusterIds: readonly bigint[] = [],
  options: CasefileWhereOptions = {},
): CasefileWhere {
  const scope = resolveCasefileScope(auth);

  const where: CasefileWhere = {
    tenant_id: auth.tenant_id,
    deleted_at: null,
    ...(options.allScope ? {} : casefileWhere(scope, auth.user_id)),
  };

  /**
   * Stage is the client's vocabulary: each of the 18 codes maps to exactly one `(phase, work_state)` pair. Selected
   * stages win over both phase and archive mode, because picking `CLO` obviously means the archive.
   */
  const stages = query.stage === undefined ? [] : Array.isArray(query.stage) ? query.stage : [query.stage];
  const conditions: NonNullable<CasefileWhere['AND']> = [];

  if (stages.length > 0) {
    conditions.push({
      OR: stages.map((stage) => {
        const position = LEGACY_STAGE_MAP[stage];
        return { phase: position.phase, work_state: position.work_state };
      }),
    });
  } else {
    const selected = query.phase === undefined ? [] : Array.isArray(query.phase) ? query.phase : [query.phase];
    if (selected.length > 0) where.phase = { in: selected };
    else if (query.archived !== undefined) {
      where.phase = { in: query.archived ? ARCHIVED_PHASES : ACTIVE_PHASES };
    } else if (!options.allPhases) {
      where.phase = { in: ACTIVE_PHASES };
    }
  }

  if (query.branch_id) where.branch_id = BigInt(query.branch_id);
  if (query.department_id) where.department_id = BigInt(query.department_id);
  if (query.file_classification_id) where.file_classification_id = BigInt(query.file_classification_id);
  if (query.insurer_id) where.insurer_id = BigInt(query.insurer_id);
  if (query.fraud_status) where.fraud_status = query.fraud_status;

  if (query.received_from || query.received_to) {
    const range: { gte?: Date; lte?: Date } = {};
    if (query.received_from) range.gte = new Date(`${query.received_from}T00:00:00.000Z`);
    if (query.received_to) range.lte = new Date(`${query.received_to}T00:00:00.000Z`);
    // TAT falls back to the insurer assignment date when a migrated row has no received date.
    conditions.push({
      OR: [{ received_at: range }, { received_at: null, insurer_assigned_at: range }],
    });
  }

  if (query.adjuster) {
    // CasefileAssignment has no User relation; resolve the matching users first and filter by id.
    conditions.push({
      assignments: {
        some: {
          role_type: 'ADJUSTER',
          ended_at: null,
          user_id: { in: [...adjusterIds] },
        },
      },
    });
  }

  if (query.adjuster_id) {
    conditions.push({
      assignments: {
        some: { role_type: 'ADJUSTER', ended_at: null, user_id: BigInt(query.adjuster_id) },
      },
    });
  }

  if (query.vehicle_no) {
    conditions.push({ vehicle_no: { contains: query.vehicle_no } });
  }

  if (query.reference) {
    const reference = query.reference.trim();
    // The printed AASB reference embeds the numeric casefile id; accept either the full string or that ordinal.
    const numeric = reference.match(/\d{1,12}/)?.[0];
    conditions.push({
      OR: [{ reference_no: { contains: reference } }, ...(numeric ? [{ id: BigInt(numeric) }] : [])],
    });
  }

  if (query.q) {
    const q = query.q;
    const numeric = /^\d{1,12}$/.test(q) ? BigInt(q) : null;
    conditions.push({
      OR: [
        { claim_no: { contains: q } },
        { vehicle_no: { contains: q } },
        { insured_name: { contains: q } },
        { policy_no: { contains: q } },
        ...(numeric ? [{ id: numeric }] : []),
      ],
    });
  }

  if (conditions.length > 0) where.AND = conditions;

  return where;
}

export function parseSort(sort: string | undefined): { field: string; descending: boolean } {
  const raw = sort ?? '-updated';
  const descending = raw.startsWith('-');
  return { field: descending ? raw.slice(1) : raw, descending };
}

/**
 * Direct sorts map to a column or a to-one relation. `reference` sorts by the numeric id (the ordinal in the printed
 * reference); department and classification are separate sort keys.
 *
 * `stage` and `adjuster` are computed values (the legacy stage comes from phase + work_state; the adjuster comes from
 * the active assignment), so the store handles them by sorting ids first.
 */
export function buildOrderBy(sort: string | undefined): CasefileOrderBy {
  const { field, descending } = parseSort(sort);
  const dir = descending ? ('desc' as const) : ('asc' as const);

  switch (field) {
    case 'id':
    case 'phase':
    case 'invoiced_at':
    case 'closed_at':
      return { [field]: dir } as CasefileOrderBy;
    case 'received':
    case 'received_at':
      return { received_at: dir };
    case 'updated':
    case 'updated_at':
      return { updated_at: dir };
    case 'insured':
      return { insured_name: dir };
    case 'vehicle':
      return { vehicle_no: dir };
    case 'department':
      return { department: { name: dir } };
    case 'insurer':
      return { insurer: { name: dir } };
    case 'branch':
      return { branch: { name: dir } };
    case 'reference':
      // The reference's meaningful ordinal is the casefile id. Sorting by department first made a newly created file
      // appear in the middle of the list, which is not what "Reference" means to the queue. Department has its own key.
      return [{ id: dir }];
    case 'stage':
    case 'adjuster':
    case 'tat':
    case 'days':
      throw new AppError('INVALID_REQUEST', `${field} is sorted by the casefile store`);
    default:
      throw new AppError('INVALID_REQUEST', `Cannot sort by ${field}`);
  }
}

/** The V3 stage order, then phase order for positions the legacy map does not cover. */
function stageRank(phase: string, workState: string): number {
  const legacy = legacyStageFor(phase, workState);
  if (legacy !== null) return STAGE_RANK.get(legacy) ?? LEGACY_STAGES.length;
  return LEGACY_STAGES.length + (PHASE_RANK.get(phase) ?? 0) * 10;
}

function compareIds(left: bigint, right: bigint): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

type SortCandidate = { id: bigint; phase: string; work_state: string };

/** Branch acceptance is the one stage where the branch itself is the blocker; pin it above the normal urgency order. */
export function isAwaitingBranchAccept(row: { phase: string; work_state: string }): boolean {
  return legacyStageFor(row.phase, row.work_state) === 'BRAC';
}

/** A branch manager/clerk sees incoming files first, in both sort directions, until they accept or decline them. */
export function branchPriority(
  left: { phase: string; work_state: string },
  right: { phase: string; work_state: string },
  enabled: boolean,
): number {
  if (!enabled) return 0;
  return Number(isAwaitingBranchAccept(right)) - Number(isAwaitingBranchAccept(left));
}

function sortCandidates(
  rows: SortCandidate[],
  field: 'stage' | 'adjuster',
  descending: boolean,
  adjusters: Map<string, string>,
  prioritizeBranchAccept = false,
): SortCandidate[] {
  const direction = descending ? -1 : 1;

  return rows
    .map((row) => ({ ...row, assignee: field === 'adjuster' ? (adjusters.get(String(row.id)) ?? '') : '' }))
    .sort((left, right) => {
      const byBranch = branchPriority(left, right, prioritizeBranchAccept);
      if (byBranch !== 0) return byBranch;
      if (field === 'stage') {
        const diff = stageRank(left.phase, left.work_state) - stageRank(right.phase, right.work_state);
        if (diff !== 0) return diff * direction;
      } else {
        // Files without an adjuster stay at the end in both directions.
        if (!left.assignee && right.assignee) return 1;
        if (left.assignee && !right.assignee) return -1;
        const diff = left.assignee.localeCompare(right.assignee);
        if (diff !== 0) return diff * direction;
      }
      return compareIds(left.id, right.id) * direction;
    });
}

const TAT_RANK: Record<CasefileSummary['tat_state'], number> = { overdue: 0, alert: 1, ok: 2, none: 3 };

/** Most urgent first: overdue, alert, within TAT, then files with no threshold. */
function sortByTat<T extends Parameters<typeof tatFor>[0] & { id: bigint; phase: string; work_state: string }>(
  rows: T[],
  rules: readonly TatRule[],
  now: Date,
  descending: boolean,
  prioritizeBranchAccept = false,
): Array<T & { tat: ReturnType<typeof tatFor> }> {
  const direction = descending ? -1 : 1;

  return rows
    .map((row) => ({ ...row, tat: tatFor(row, rules, now) }))
    .sort((left, right) => {
      const byBranch = branchPriority(left, right, prioritizeBranchAccept);
      if (byBranch !== 0) return byBranch;
      const byState = TAT_RANK[left.tat.tat_state] - TAT_RANK[right.tat.tat_state];
      if (byState !== 0) return byState * direction;
      const byDays = right.tat.days_open - left.tat.days_open;
      if (byDays !== 0) return byDays * direction;
      return compareIds(left.id, right.id) * direction;
    });
}

/** Raw DOA age, including files with no threshold. Home uses this by default. */
function sortByDays<T extends Parameters<typeof tatFor>[0] & { id: bigint; phase: string; work_state: string }>(
  rows: T[],
  rules: readonly TatRule[],
  now: Date,
  descending: boolean,
  prioritizeBranchAccept = false,
): Array<T & { tat: ReturnType<typeof tatFor> }> {
  const direction = descending ? -1 : 1;

  return rows
    .map((row) => ({ ...row, tat: tatFor(row, rules, now) }))
    .sort((left, right) => {
      const byBranch = branchPriority(left, right, prioritizeBranchAccept);
      if (byBranch !== 0) return byBranch;
      const byDays = left.tat.days_open - right.tat.days_open;
      if (byDays !== 0) return byDays * direction;
      return compareIds(left.id, right.id) * direction;
    });
}

function toSummary(
  row: SummaryRow,
  adjusterName: Map<string, string>,
  tat: ReturnType<typeof tatFor>,
): CasefileSummary {
  return {
    id: Number(row.id),
    reference: buildReference({
      id: row.id,
      created_at: row.created_at,
      departmentName: row.department?.name ?? null,
      classificationCode: row.file_classification?.code ?? null,
      branchCode: row.branch?.code ?? null,
    }),
    phase: row.phase as CasefileSummary['phase'],
    work_state: row.work_state as CasefileSummary['work_state'],
    legacy_stage: legacyStageFor(row.phase, row.work_state),
    branch_id: row.branch_id === null ? null : Number(row.branch_id),
    branch_name: row.branch?.name ?? null,
    department_id: row.department_id === null ? null : Number(row.department_id),
    file_classification_id: row.file_classification_id === null ? null : Number(row.file_classification_id),
    insurer_id: row.insurer_id === null ? null : Number(row.insurer_id),
    insurer_name: row.insurer?.name ?? null,
    adjuster_name: adjusterName.get(String(row.assignments[0]?.user_id ?? '')) ?? null,
    claim_no: row.claim_no,
    vehicle_no: row.vehicle_no,
    insured_name: row.insured_name,
    received_at: dateOnly(row.received_at),
    invoiced_at: dateOnly(row.invoiced_at),
    closed_at: dateOnly(row.closed_at),
    ...tat,
    is_flagged: row.is_flagged,
    fraud_status: row.fraud_status as CasefileSummary['fraud_status'],
    row_version: row.row_version,
    updated_at: row.updated_at.toISOString(),
  };
}

/** Resolve the active adjuster names for the rows already carrying their assignment (the page path). */
async function adjusterNamesForRows(prisma: PrismaClient, rows: SummaryRow[]): Promise<Map<string, string>> {
  const userIds = [...new Set(rows.flatMap((row) => row.assignments.map((assignment) => assignment.user_id)))];
  if (userIds.length === 0) return new Map();

  const users = await prisma.user.findMany({
    where: { id: { in: userIds } },
    select: { id: true, username: true, full_name: true },
  });

  return new Map(users.map((user) => [String(user.id), user.username?.trim() || user.full_name]));
}

/** Resolve adjuster names for a candidate set (the computed-sort path, before pagination). */
async function adjusterNamesForIds(prisma: PrismaClient, ids: bigint[]): Promise<Map<string, string>> {
  if (ids.length === 0) return new Map();

  const assignments = await prisma.casefileAssignment.findMany({
    where: { casefile_id: { in: ids }, role_type: 'ADJUSTER', ended_at: null },
    select: { casefile_id: true, user_id: true },
  });
  if (assignments.length === 0) return new Map();

  const userIds = [...new Set(assignments.map((assignment) => assignment.user_id))];
  const users = await prisma.user.findMany({
    where: { id: { in: userIds } },
    select: { id: true, username: true, full_name: true },
  });
  const names = new Map(users.map((user) => [String(user.id), user.username?.trim() || user.full_name]));

  return new Map(
    assignments.map((assignment) => [String(assignment.casefile_id), names.get(String(assignment.user_id)) ?? '']),
  );
}

/** Resolve the free-text adjuster filter to tenant users before filtering their active assignments. */
async function adjusterIdsFor(prisma: PrismaClient, tenantId: bigint, term: string): Promise<bigint[]> {
  const users = await prisma.user.findMany({
    where: {
      tenant_id: tenantId,
      OR: [{ username: { contains: term } }, { full_name: { contains: term } }],
    },
    select: { id: true },
    take: 500,
  });
  return users.map((user) => user.id);
}

function businessDateText(value: Date | null): string {
  if (!value) return '';
  const year = String(value.getUTCFullYear());
  const month = String(value.getUTCMonth() + 1).padStart(2, '0');
  const day = String(value.getUTCDate()).padStart(2, '0');
  return `${day}/${month}/${year}`;
}

const KL_DATE = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Kuala_Lumpur',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

function klDateText(value: Date | null): string {
  return value ? KL_DATE.format(value) : '';
}

function chunks<T>(values: readonly T[], size: number): T[][] {
  const result: T[][] = [];
  for (let index = 0; index < values.length; index += size) result.push(values.slice(index, index + size));
  return result;
}

/** V3's REPORT SUBMISSION DATE is the completion of investigation. V4 stores it as an event, not a column. */
async function completionDates(
  prisma: PrismaClient,
  tenantId: bigint,
  ids: readonly bigint[],
): Promise<Map<string, Date>> {
  const dates = new Map<string, Date>();
  for (const group of chunks(ids, 5_000)) {
    const rows = await prisma.casefileEvent.groupBy({
      by: ['casefile_id'],
      where: { tenant_id: tenantId, casefile_id: { in: [...group] }, event_code: 'INVESTIGATION_COMPLETED' },
      _min: { occurred_at: true },
    });
    for (const row of rows) {
      if (row._min.occurred_at) dates.set(String(row.casefile_id), row._min.occurred_at);
    }
  }
  return dates;
}

async function describeSearchFilters(
  prisma: PrismaClient,
  tenantId: bigint,
  query: CasefileListQuery,
): Promise<string> {
  const stageCodes = query.stage === undefined ? [] : Array.isArray(query.stage) ? query.stage : [query.stage];
  const [insurer, branch, department, classification, adjuster] = await Promise.all([
    query.insurer_id
      ? prisma.insurer.findFirst({
          where: { id: BigInt(query.insurer_id), tenant_id: tenantId },
          select: { name: true },
        })
      : null,
    query.branch_id
      ? prisma.branch.findFirst({ where: { id: BigInt(query.branch_id), tenant_id: tenantId }, select: { name: true } })
      : null,
    query.department_id
      ? prisma.department.findFirst({
          where: { id: BigInt(query.department_id), tenant_id: tenantId },
          select: { name: true },
        })
      : null,
    query.file_classification_id
      ? prisma.fileClassification.findFirst({
          where: { id: BigInt(query.file_classification_id), department: { tenant_id: tenantId } },
          select: { code: true },
        })
      : null,
    query.adjuster_id
      ? prisma.user.findFirst({
          where: { id: BigInt(query.adjuster_id), tenant_id: tenantId },
          select: { username: true, full_name: true },
        })
      : null,
  ]);

  const parts: string[] = [];
  if (query.q) parts.push(`Keyword: ${query.q}`);
  if (insurer) parts.push(`Insurer: ${insurer.name}`);
  if (branch) parts.push(`Branch: ${branch.name}`);
  if (department) parts.push(`Department: ${department.name}`);
  if (classification) parts.push(`File Classification: ${classification.code}`);
  if (query.adjuster) parts.push(`Adjuster: ${query.adjuster}`);
  else if (adjuster) parts.push(`Adjuster: ${adjuster.username?.trim() || adjuster.full_name}`);
  if (stageCodes.length > 0) parts.push(`Status: ${stageCodes.map(exportStageLabel).join(', ')}`);
  if (query.vehicle_no) parts.push(`Vehicle No: ${query.vehicle_no.toUpperCase()}`);
  if (query.reference) parts.push(`AASB Ref: ${query.reference}`);
  if (query.received_from || query.received_to) {
    parts.push(`Assignment Date FROM: ${query.received_from ?? '-'} TO: ${query.received_to ?? '-'}`);
  }

  return `FILTERED BY: ${parts.length > 0 ? parts.join(' | ') : 'None'}`;
}

export type CasefileStore = {
  list(
    auth: AuthContext,
    query: CasefileListQuery,
  ): Promise<{
    data: CasefileSummary[];
    meta: { page: number; page_size: number; total: number };
  }>;
  /** Detail-Search: tenant-wide, all phases by default. */
  search(
    auth: AuthContext,
    query: CasefileListQuery,
  ): Promise<{
    data: CasefileSummary[];
    meta: { page: number; page_size: number; total: number };
  }>;
  searchDetail(auth: AuthContext, id: bigint): Promise<CasefileSearchDetail | null>;
  /** Detail-Search Excel export, in the V3 File Report layout. */
  searchExportXlsx(auth: AuthContext, query: CasefileListQuery): Promise<Buffer>;
  stats(auth: AuthContext): Promise<CasefileStats>;
  tatAttention(auth: AuthContext): Promise<CasefileTatAttention>;
  myTasks(
    auth: AuthContext,
    query: CasefileListQuery,
  ): Promise<{ data: CasefileSummary[]; meta: { page: number; page_size: number; total: number } }>;
  listing(auth: AuthContext, dimension: CasefileListingDimension): Promise<CasefileListing>;
  exportCsv(auth: AuthContext, query: CasefileListQuery): Promise<string>;
  get(auth: AuthContext, id: bigint): Promise<CasefileDetail | null>;
};

function csvCell(value: string | number | null): string {
  let text = value === null ? '' : String(value);
  // Stop a spreadsheet from treating a user-controlled field as a formula.
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

async function listWithWhere(
  prisma: PrismaClient,
  auth: AuthContext,
  query: CasefileListQuery,
  where: CasefileWhere,
  options: { prioritizeBranchAccept?: boolean } = {},
): Promise<{ data: CasefileSummary[]; meta: { page: number; page_size: number; total: number } }> {
  const { field, descending } = parseSort(query.sort);
  const prioritizeBranchAccept = options.prioritizeBranchAccept ?? false;
  const skip = (query.page - 1) * query.page_size;
  const take = query.page_size;
  const now = new Date();
  const tatRules = await loadTatRules(prisma, auth.tenant_id);

  if (field === 'stage' || field === 'adjuster' || field === 'tat' || field === 'days') {
    /**
     * These keys are derived: the stage from phase + work_state, the adjuster from the active assignment and TAT
     * from the effective threshold. Prisma cannot order a page by any of them, so rank the in-scope ids first and
     * fetch only the requested page.
     */
    const [total, candidates] = await Promise.all([
      prisma.casefile.count({ where }),
      prisma.casefile.findMany({
        where,
        select: {
          id: true,
          phase: true,
          work_state: true,
          insurer_id: true,
          file_classification_id: true,
          received_at: true,
          insurer_assigned_at: true,
          created_at: true,
          closed_at: true,
          cancelled_at: true,
        },
      }),
    ]);

    const adjusters =
      field === 'adjuster'
        ? await adjusterNamesForIds(
            prisma,
            candidates.map((candidate) => candidate.id),
          )
        : new Map<string, string>();

    const sorted =
      field === 'tat'
        ? sortByTat(candidates, tatRules, now, descending, prioritizeBranchAccept)
        : field === 'days'
          ? sortByDays(candidates, tatRules, now, descending, prioritizeBranchAccept)
          : sortCandidates(candidates, field, descending, adjusters, prioritizeBranchAccept);
    const pageIds = sorted.slice(skip, skip + take).map((candidate) => candidate.id);

    if (pageIds.length === 0) return { data: [], meta: { page: query.page, page_size: take, total } };

    const rows = await prisma.casefile.findMany({
      where: { ...where, id: { in: pageIds } },
      select: SUMMARY_SELECT,
    });
    const byId = new Map(rows.map((row) => [String(row.id), row]));
    const ordered = pageIds.flatMap((id) => {
      const row = byId.get(String(id));
      return row ? [row] : [];
    });
    const names = await adjusterNamesForRows(prisma, ordered);

    return {
      data: ordered.map((row) => toSummary(row, names, tatFor(row, tatRules, now))),
      meta: { page: query.page, page_size: take, total },
    };
  }

  const orderBy = buildOrderBy(query.sort);
  const [rows, total] = await Promise.all([
    prisma.casefile.findMany({ where, orderBy, skip, take, select: SUMMARY_SELECT }),
    prisma.casefile.count({ where }),
  ]);
  const names = await adjusterNamesForRows(prisma, rows);

  return {
    data: rows.map((row) => toSummary(row, names, tatFor(row, tatRules, now))),
    meta: { page: query.page, page_size: take, total },
  };
}

/** Detail-Search is an explicit tenant-wide read; the regular list/detail routes keep the row scope. */
function detailSearchAuth(auth: AuthContext): AuthContext {
  return { ...auth, permissions: [...auth.permissions, 'casefile.read.all'] };
}

async function exportCsvWith(
  prisma: PrismaClient,
  auth: AuthContext,
  query: CasefileListQuery,
  options: CasefileWhereOptions = {},
): Promise<string> {
  const { field, descending } = parseSort(query.sort);
  const computedField = field === 'stage' || field === 'adjuster' || field === 'tat' || field === 'days' ? field : null;
  const adjusterIds = query.adjuster ? await adjusterIdsFor(prisma, auth.tenant_id, query.adjuster) : [];
  const pageOnly = query.page_only === true;
  const skip = (query.page - 1) * query.page_size;
  const take = query.page_size;
  const [rows, rules] = await Promise.all([
    prisma.casefile.findMany({
      where: buildCasefileWhere(auth, query, adjusterIds, options),
      ...(computedField === null ? { orderBy: buildOrderBy(query.sort), ...(pageOnly ? { skip, take } : {}) } : {}),
      select: SUMMARY_SELECT,
    }),
    loadTatRules(prisma, auth.tenant_id),
  ]);
  const names = await adjusterNamesForRows(prisma, rows);
  const now = new Date();
  const ordered: SummaryRow[] =
    computedField === null
      ? rows
      : computedField === 'tat'
        ? (sortByTat(rows, rules, now, descending) as SummaryRow[])
        : computedField === 'days'
          ? (sortByDays(rows, rules, now, descending) as SummaryRow[])
          : (sortCandidates(rows, computedField, descending, names) as SummaryRow[]);
  const windowed = pageOnly && computedField !== null ? ordered.slice(skip, skip + take) : ordered;

  const header = [
    'Reference',
    'Claim no',
    'Insured',
    'Vehicle',
    'Insurer',
    'Branch',
    'Stage',
    'Adjuster',
    'Received',
    'Days open',
    'TAT state',
    'TAT max days',
    'Updated',
  ];
  const lines = windowed.map((row) => {
    const summary = toSummary(row, names, tatFor(row, rules, now));
    return [
      summary.reference,
      summary.claim_no,
      summary.insured_name,
      summary.vehicle_no,
      summary.insurer_name,
      summary.branch_name,
      summary.legacy_stage,
      summary.adjuster_name,
      summary.received_at,
      summary.days_open,
      summary.tat_state,
      summary.tat_max_days,
      summary.updated_at,
    ]
      .map(csvCell)
      .join(',');
  });

  // BOM so Excel opens the UTF-8 file correctly; CRLF keeps Windows happy.
  return `\uFEFF${[header.join(','), ...lines].join('\r\n')}\r\n`;
}

export function createCasefileStore(prisma: PrismaClient): CasefileStore {
  return {
    async list(auth, query) {
      assertCanReadCasefiles(auth);
      const adjusterIds = query.adjuster ? await adjusterIdsFor(prisma, auth.tenant_id, query.adjuster) : [];
      return listWithWhere(prisma, auth, query, buildCasefileWhere(auth, query, adjusterIds), {
        prioritizeBranchAccept: auth.roles.includes('branchmanager') || auth.roles.includes('branchclerk'),
      });
    },

    async search(auth, query) {
      // Deliberate product decision: Detail-Search spans the whole tenant, not the caller's casefile scope.
      const elevated = detailSearchAuth(auth);
      const adjusterIds = query.adjuster ? await adjusterIdsFor(prisma, auth.tenant_id, query.adjuster) : [];
      return listWithWhere(
        prisma,
        elevated,
        query,
        buildCasefileWhere(elevated, query, adjusterIds, { allScope: true, allPhases: true }),
      );
    },

    async searchDetail(auth, id) {
      const elevated = detailSearchAuth(auth);
      const detail = await this.get(elevated, id);
      if (!detail) return null;

      const [finalReports, creator] = await Promise.all([
        prisma.document.findMany({
          where: { tenant_id: auth.tenant_id, casefile_id: id, section_code: 'FINAL', deleted_at: null },
          orderBy: { uploaded_at: 'desc' },
          select: documentSelect,
        }),
        prisma.casefile.findFirst({
          where: { id, tenant_id: auth.tenant_id, deleted_at: null },
          select: { created_by: true },
        }),
      ]);

      const createdBy =
        creator?.created_by === null || creator?.created_by === undefined
          ? null
          : await prisma.user.findFirst({
              where: { id: creator.created_by, tenant_id: auth.tenant_id },
              select: { username: true, full_name: true },
            });

      return {
        ...detail,
        created_by_name: createdBy?.username?.trim() || createdBy?.full_name || null,
        final_reports: finalReports.map(toDocument),
      } satisfies CasefileSearchDetail;
    },

    async stats(auth) {
      assertCanReadCasefiles(auth);

      const base: CasefileWhere = {
        tenant_id: auth.tenant_id,
        deleted_at: null,
        ...casefileWhere(resolveCasefileScope(auth), auth.user_id),
      };

      const [activeRows, archived, newPending] = await Promise.all([
        prisma.casefile.findMany({
          where: { ...base, phase: { in: ACTIVE_PHASES } },
          select: {
            insurer_id: true,
            file_classification_id: true,
            received_at: true,
            insurer_assigned_at: true,
            created_at: true,
            closed_at: true,
            cancelled_at: true,
          },
        }),
        prisma.casefile.count({ where: { ...base, phase: { in: ARCHIVED_PHASES } } }),
        prisma.casefile.count({
          where: { ...base, phase: 'INTAKE', work_state: { in: ['UNASSIGNED', 'WAITING'] } },
        }),
      ]);

      const rules = await loadTatRules(prisma, auth.tenant_id);
      const now = new Date();
      let tatDueToday = 0;
      let tatAlert = 0;
      let tatOverdue = 0;

      for (const row of activeRows) {
        // "Due today" means the file has reached or passed its maximum TAT as of today.
        const state = tatFor(row, rules, now).tat_state;
        if (state === 'overdue') {
          tatOverdue += 1;
          tatDueToday += 1;
        } else if (state === 'alert') {
          tatAlert += 1;
        }
      }

      return {
        active: activeRows.length,
        archived,
        tat_due_today: tatDueToday,
        new_pending: newPending,
        tat_alert: tatAlert,
        tat_overdue: tatOverdue,
        tat_total: tatAlert + tatOverdue,
      };
    },

    async tatAttention(auth) {
      assertCanReadCasefiles(auth);

      const base: CasefileWhere = {
        tenant_id: auth.tenant_id,
        deleted_at: null,
        ...casefileWhere(resolveCasefileScope(auth), auth.user_id),
        phase: { in: ACTIVE_PHASES },
      };

      const [rows, rules] = await Promise.all([
        prisma.casefile.findMany({ where: base, select: SUMMARY_SELECT }),
        loadTatRules(prisma, auth.tenant_id),
      ]);
      const now = new Date();
      const ranked = rows.map((row) => ({ row, tat: tatFor(row, rules, now) }));
      const alert = ranked
        .filter((entry) => entry.tat.tat_state === 'alert')
        .sort((left, right) => right.tat.days_open - left.tat.days_open)
        .slice(0, 10);
      const overdue = ranked
        .filter((entry) => entry.tat.tat_state === 'overdue')
        .sort((left, right) => right.tat.days_open - left.tat.days_open)
        .slice(0, 10);
      const names = await adjusterNamesForRows(
        prisma,
        [...alert, ...overdue].map((entry) => entry.row),
      );

      return {
        alert: alert.map((entry) => toSummary(entry.row, names, entry.tat)),
        overdue: overdue.map((entry) => toSummary(entry.row, names, entry.tat)),
      };
    },

    async myTasks(auth, query) {
      assertCanReadCasefiles(auth);
      const where = buildCasefileWhere(auth, { ...query, archived: false });
      where.phase = { in: ACTIVE_PHASES };
      where.assignments = { some: { user_id: auth.user_id, ended_at: null } };
      return listWithWhere(prisma, auth, query, where);
    },

    async listing(auth, dimension) {
      assertCanReadCasefiles(auth);
      const base: CasefileWhere = {
        tenant_id: auth.tenant_id,
        deleted_at: null,
        ...casefileWhere(resolveCasefileScope(auth), auth.user_id),
      };

      const [activeRows, archivedGroups] = await Promise.all([
        prisma.casefile.findMany({
          where: { ...base, phase: { in: ACTIVE_PHASES } },
          select: { branch_id: true, department_id: true, phase: true, work_state: true },
        }),
        dimension === 'branch'
          ? prisma.casefile.groupBy({
              by: ['branch_id'],
              where: { ...base, phase: { in: ARCHIVED_PHASES } },
              _count: { _all: true },
            })
          : prisma.casefile.groupBy({
              by: ['department_id'],
              where: { ...base, phase: { in: ARCHIVED_PHASES } },
              _count: { _all: true },
            }),
      ]);

      const groups = new Map<string, { active: number; archived: number; stages: Record<string, number> }>();
      const ensure = (id: bigint | null) => {
        if (id === null) return null;
        const key = String(id);
        const existing = groups.get(key) ?? { active: 0, archived: 0, stages: {} };
        groups.set(key, existing);
        return existing;
      };

      for (const row of activeRows) {
        const entry = ensure(dimension === 'branch' ? row.branch_id : row.department_id);
        if (!entry) continue;
        entry.active += 1;
        const stage = legacyStageFor(row.phase, row.work_state);
        if (stage) entry.stages[stage] = (entry.stages[stage] ?? 0) + 1;
      }

      for (const row of archivedGroups) {
        const id =
          dimension === 'branch'
            ? (row as { branch_id: bigint | null }).branch_id
            : (row as { department_id: bigint | null }).department_id;
        const entry = ensure(id);
        if (entry) entry.archived += (row as { _count: { _all: number } })._count._all;
      }

      const ids = [...groups.keys()].map((key) => BigInt(key));
      const refs =
        ids.length === 0
          ? []
          : dimension === 'branch'
            ? await prisma.branch.findMany({
                where: { id: { in: ids } },
                select: { id: true, code: true, name: true },
              })
            : await prisma.department.findMany({
                where: { id: { in: ids } },
                select: { id: true, code: true, name: true },
              });
      const byId = new Map(refs.map((ref) => [String(ref.id), ref]));

      return {
        group_by: dimension,
        groups: [...groups.entries()]
          .flatMap(([key, entry]) => {
            const ref = byId.get(key);
            if (!ref) return [];
            return [
              {
                id: Number(key),
                code: ref.code,
                name: ref.name,
                total: entry.active + entry.archived,
                active: entry.active,
                archived: entry.archived,
                stages: entry.stages,
              },
            ];
          })
          .sort((left, right) => left.name.localeCompare(right.name, 'en')),
      };
    },

    async exportCsv(auth, query) {
      assertCanReadCasefiles(auth);
      return exportCsvWith(prisma, auth, query);
    },

    async searchExportXlsx(auth, query) {
      // Same tenant-wide decision as Detail-Search. V3 orders its File Report by days, largest first.
      const elevated = detailSearchAuth(auth);
      const exportQuery: CasefileListQuery = { ...query, sort: '-days' };
      const adjusterIds = exportQuery.adjuster
        ? await adjusterIdsFor(prisma, auth.tenant_id, exportQuery.adjuster)
        : [];
      const where = buildCasefileWhere(elevated, exportQuery, adjusterIds, { allScope: true, allPhases: true });
      const [rows, rules] = await Promise.all([
        prisma.casefile.findMany({ where, select: EXPORT_SELECT }),
        loadTatRules(prisma, auth.tenant_id),
      ]);
      const now = new Date();
      const ids = rows.map((row) => row.id);
      const [adjusters, completions] = await Promise.all([
        adjusterNamesForIds(prisma, ids),
        completionDates(prisma, auth.tenant_id, ids),
      ]);

      const sorted = rows
        .map((row) => ({ row, tat: tatFor(row, rules, now) }))
        .sort((left, right) => right.tat.days_open - left.tat.days_open || compareIds(left.row.id, right.row.id));

      const pageOnly = query.page_only === true;
      const skip = (query.page - 1) * query.page_size;
      const selected = pageOnly ? sorted.slice(skip, skip + query.page_size) : sorted;

      const exportRows: ExportRow[] = selected.map(({ row, tat }) => ({
        handler: row.handler?.name ?? '',
        claimNo: row.claim_no ?? '',
        insuredName: row.insured_name ?? '',
        vehicleNo: row.vehicle_no?.toUpperCase() ?? '',
        insurer: row.insurer?.name ?? '',
        claimType: row.department?.name ?? '',
        branch: row.branch?.name ?? '',
        department: row.department?.name ?? '',
        fileClassification: row.file_classification?.code ?? '',
        adjuster: adjusters.get(String(row.id)) ?? '',
        aasbRef: buildReference({
          id: row.id,
          created_at: row.created_at,
          departmentName: row.department?.name ?? null,
          classificationCode: row.file_classification?.code ?? null,
          branchCode: row.branch?.code ?? null,
        }),
        dateOfAssign: businessDateText(row.received_at),
        dateOfLoss: businessDateText(row.date_of_loss),
        days: tat.days_open,
        acknowledgementDate: klDateText(row.created_at),
        submissionDate: klDateText(completions.get(String(row.id)) ?? null),
        status: exportStageLabel(legacyStageFor(row.phase, row.work_state)),
        invoiceNo: row.invoice_no ?? '',
        invoiceTotal: row.invoice_total === null ? '' : Number(row.invoice_total),
      }));

      const filterLine = await describeSearchFilters(prisma, auth.tenant_id, query);
      return buildCasefileWorkbook(exportRows, filterLine, new Date());
    },

    async get(auth, id) {
      assertCanReadCasefiles(auth);

      const where: CasefileWhere = {
        id,
        tenant_id: auth.tenant_id,
        deleted_at: null,
        ...casefileWhere(resolveCasefileScope(auth), auth.user_id),
      };

      const row = await prisma.casefile.findFirst({
        where,
        select: {
          id: true,
          phase: true,
          work_state: true,
          reference_no: true,
          branch_id: true,
          department_id: true,
          file_classification_id: true,
          insurer_id: true,
          claim_no: true,
          vehicle_no: true,
          vehicle_no_normalised: true,
          vehicle_model: true,
          date_of_loss: true,
          time_of_loss: true,
          place_of_loss: true,
          postcode: true,
          insured_name: true,
          insured_nric_enc: true,
          insured_phone: true,
          insured_email: true,
          driver_name: true,
          driver_nric_enc: true,
          driver_phone: true,
          driver_email: true,
          policy_no: true,
          cover_from: true,
          cover_to: true,
          police_report_no: true,
          police_report_date: true,
          police_report_time: true,
          solicitor_name: true,
          solicitor_phone: true,
          solicitor_email: true,
          counsel_name: true,
          counsel_phone: true,
          counsel_email: true,
          third_party_name: true,
          third_party_nric_enc: true,
          third_party_phone: true,
          third_party_email: true,
          third_party_vehicle_no: true,
          third_party_vehicle_model: true,
          third_party_solicitor: true,
          third_party_solicitor_email: true,
          insurer_comment: true,
          is_flagged: true,
          fraud_status: true,
          flag_reason: true,
          received_at: true,
          insurer_assigned_at: true,
          invoiced_at: true,
          invoice_no: true,
          invoice_total: true,
          invoice_fee_note: true,
          dispatched_at: true,
          closed_at: true,
          cancelled_at: true,
          cancelled_by: true,
          cancel_reason: true,
          created_at: true,
          updated_at: true,
          row_version: true,
          branch: { select: { id: true, name: true, code: true } },
          department: { select: { id: true, name: true } },
          file_classification: { select: { id: true, code: true, description: true } },
          insurer: { select: { id: true, name: true } },
          handler: { select: { id: true, name: true } },
          state: { select: { id: true, name: true } },
          district: { select: { id: true, name: true } },
          assignments: {
            orderBy: { assigned_at: 'desc' },
            select: {
              id: true,
              role_type: true,
              user_id: true,
              branch_id: true,
              assigned_at: true,
              accepted_at: true,
              ended_at: true,
              end_reason: true,
            },
          },
          claim: {
            select: {
              adjuster_id: true,
              mileage: true,
              additional: true,
              sd_stamps: true,
              medical_report: true,
              police_doc: true,
              jpj_doc: true,
              misc: true,
              typing: true,
            },
          },
        },
      });

      if (!row) return null;

      const tat = tatFor(row, await loadTatRules(prisma, auth.tenant_id), new Date());
      const assignmentUserIds = [...new Set(row.assignments.map((assignment) => assignment.user_id))];
      const assignmentUsers =
        assignmentUserIds.length > 0
          ? await prisma.user.findMany({
              where: { id: { in: assignmentUserIds } },
              select: { id: true, full_name: true },
            })
          : [];
      const userName = new Map(assignmentUsers.map((user) => [String(user.id), user.full_name]));

      const documentCounts = await prisma.document.groupBy({
        by: ['section_code'],
        where: { casefile_id: id, deleted_at: null },
        _count: { _all: true },
      });

      const claim = row.claim;
      const claimTotal = claim
        ? [
            claim.mileage,
            claim.additional,
            claim.sd_stamps,
            claim.medical_report,
            claim.police_doc,
            claim.jpj_doc,
            claim.misc,
            claim.typing,
          ].reduce((sum, value) => sum + Number(value.toFixed(2)), 0)
        : 0;

      const assignments: CasefileAssignment[] = row.assignments.map((assignment) => ({
        id: Number(assignment.id),
        role_type: assignment.role_type as CasefileAssignment['role_type'],
        user_id: Number(assignment.user_id),
        user_name: userName.get(String(assignment.user_id)) ?? `User ${String(assignment.user_id)}`,
        branch_id: assignment.branch_id === null ? null : Number(assignment.branch_id),
        assigned_at: assignment.assigned_at.toISOString(),
        accepted_at: isoOrNull(assignment.accepted_at),
        ended_at: isoOrNull(assignment.ended_at),
        end_reason: assignment.end_reason,
      }));

      return {
        id: Number(row.id),
        reference: buildReference({
          id: row.id,
          created_at: row.created_at,
          departmentName: row.department?.name ?? null,
          classificationCode: row.file_classification?.code ?? null,
          branchCode: row.branch?.code ?? null,
        }),
        phase: row.phase as CasefileDetail['phase'],
        work_state: row.work_state as CasefileDetail['work_state'],
        legacy_stage: legacyStageFor(row.phase, row.work_state),
        reference_no: row.reference_no,

        branch_id: row.branch_id === null ? null : Number(row.branch_id),
        branch_name: row.branch?.name ?? null,
        department_id: row.department_id === null ? null : Number(row.department_id),
        file_classification_id: row.file_classification_id === null ? null : Number(row.file_classification_id),
        insurer_id: row.insurer_id === null ? null : Number(row.insurer_id),
        insurer_name: row.insurer?.name ?? null,
        adjuster_name:
          assignments.find((assignment) => assignment.role_type === 'ADJUSTER' && assignment.ended_at === null)
            ?.user_name ?? null,

        branch: row.branch ? { id: Number(row.branch.id), name: row.branch.name } : null,
        department: row.department ? { id: Number(row.department.id), name: row.department.name } : null,
        file_classification: row.file_classification
          ? {
              id: Number(row.file_classification.id),
              name: row.file_classification.description ?? String(row.file_classification.id),
            }
          : null,
        insurer: row.insurer ? { id: Number(row.insurer.id), name: row.insurer.name } : null,
        handler: row.handler ? { id: Number(row.handler.id), name: row.handler.name } : null,
        state: row.state ? { id: Number(row.state.id), name: row.state.name } : null,
        district: row.district ? { id: Number(row.district.id), name: row.district.name } : null,

        claim_no: row.claim_no,
        vehicle_no: row.vehicle_no,
        vehicle_model: row.vehicle_model,
        date_of_loss: dateOnly(row.date_of_loss),
        time_of_loss: timeOnly(row.time_of_loss),
        place_of_loss: row.place_of_loss,
        postcode: row.postcode,

        insured_name: row.insured_name,
        insured_nric_on_file: row.insured_nric_enc !== null,
        insured_phone: row.insured_phone,
        insured_email: row.insured_email,
        driver_name: row.driver_name,
        driver_nric_on_file: row.driver_nric_enc !== null,
        driver_phone: row.driver_phone,
        driver_email: row.driver_email,

        policy_no: row.policy_no,
        cover_from: dateOnly(row.cover_from),
        cover_to: dateOnly(row.cover_to),
        police_report_no: row.police_report_no,
        police_report_date: dateOnly(row.police_report_date),

        solicitor_name: row.solicitor_name,
        solicitor_phone: row.solicitor_phone,
        solicitor_email: row.solicitor_email,
        counsel_name: row.counsel_name,
        counsel_phone: row.counsel_phone,
        counsel_email: row.counsel_email,

        third_party_name: row.third_party_name,
        third_party_nric_on_file: row.third_party_nric_enc !== null,
        third_party_phone: row.third_party_phone,
        third_party_email: row.third_party_email,
        third_party_vehicle_no: row.third_party_vehicle_no,
        third_party_vehicle_model: row.third_party_vehicle_model,
        third_party_solicitor: row.third_party_solicitor,
        third_party_solicitor_email: row.third_party_solicitor_email,

        insurer_comment: row.insurer_comment,
        is_flagged: row.is_flagged,
        fraud_status: row.fraud_status as CasefileDetail['fraud_status'],
        flag_reason: row.flag_reason,
        fraud_status_label: FRAUD_STATUS_LABELS[row.fraud_status as keyof typeof FRAUD_STATUS_LABELS],

        received_at: dateOnly(row.received_at),
        insurer_assigned_at: dateOnly(row.insurer_assigned_at),
        invoiced_at: dateOnly(row.invoiced_at),
        invoice_no: row.invoice_no,
        invoice_total: moneyOrNull(row.invoice_total),
        invoice_fee_note: row.invoice_fee_note,
        dispatched_at: dateOnly(row.dispatched_at),
        closed_at: dateOnly(row.closed_at),
        ...tat,
        cancelled_at: dateOnly(row.cancelled_at),
        cancelled_by: row.cancelled_by === null ? null : Number(row.cancelled_by),
        cancel_reason: row.cancel_reason,
        created_at: row.created_at.toISOString(),
        updated_at: row.updated_at.toISOString(),
        row_version: row.row_version,

        assignments,
        claim: claim
          ? {
              adjuster_id: Number(claim.adjuster_id),
              mileage: money(claim.mileage),
              additional: money(claim.additional),
              sd_stamps: money(claim.sd_stamps),
              medical_report: money(claim.medical_report),
              police_doc: money(claim.police_doc),
              jpj_doc: money(claim.jpj_doc),
              misc: money(claim.misc),
              typing: money(claim.typing),
              total: claimTotal.toFixed(2),
            }
          : null,
        document_counts: Object.fromEntries(documentCounts.map((group) => [group.section_code, group._count._all])),
      };
    },
  };
}
