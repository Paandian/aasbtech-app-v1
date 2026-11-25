import { LEGACY_STAGE_MAP, legacyStageFor, PHASES } from '@aasb/contracts';

import { AppError } from '../http/errors.js';
import { casefileWhere, resolveCasefileScope } from '../scope/casefile-scope.js';

import type { AuthContext } from '../auth/context.js';
import type { PrismaClient } from '../generated/prisma/client.js';
import type { CasefileListQuery, CasefileDetail, CasefileSummary, CasefileAssignment } from '@aasb/contracts';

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

const SORTABLE = new Set(['id', 'received_at', 'invoiced_at', 'closed_at', 'updated_at', 'phase']);

const ACTIVE_PHASES = PHASES.filter((phase) => !phase.is_archived).map((phase) => phase.code);
const ARCHIVED_PHASES = PHASES.filter((phase) => phase.is_archived).map((phase) => phase.code);

/**
 * The client-facing reference, exactly as V3 formatted it (`CaseDetail.vue`: `AA/{deptName}/{subRefCode}/{id}/{year}/{brCode}`).
 * The year is the creation year in Kuala Lumpur, not UTC — a file created on 1 January at 00:30 +08 is "26", not "25".
 */
function buildReference(parts: {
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

export function buildCasefileWhere(auth: AuthContext, query: CasefileListQuery): CasefileWhere {
  const scope = resolveCasefileScope(auth);

  const where: CasefileWhere = {
    tenant_id: auth.tenant_id,
    deleted_at: null,
    ...casefileWhere(scope, auth.user_id),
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
    where.phase =
      selected.length > 0 ? { in: selected } : { in: query.archived === true ? ARCHIVED_PHASES : ACTIVE_PHASES };
  }

  if (query.branch_id) where.branch_id = BigInt(query.branch_id);
  if (query.department_id) where.department_id = BigInt(query.department_id);
  if (query.file_classification_id) where.file_classification_id = BigInt(query.file_classification_id);
  if (query.insurer_id) where.insurer_id = BigInt(query.insurer_id);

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

export function buildOrderBy(sort: string | undefined): CasefileOrderBy {
  const raw = sort ?? '-updated_at';
  const descending = raw.startsWith('-');
  const field = descending ? raw.slice(1) : raw;

  if (!SORTABLE.has(field)) {
    throw new AppError('INVALID_REQUEST', `Cannot sort by ${field}`);
  }

  return { [field]: descending ? 'desc' : 'asc' } as CasefileOrderBy;
}

export type CasefileStore = {
  list(
    auth: AuthContext,
    query: CasefileListQuery,
  ): Promise<{
    data: CasefileSummary[];
    meta: { page: number; page_size: number; total: number };
  }>;
  get(auth: AuthContext, id: bigint): Promise<CasefileDetail | null>;
};

export function createCasefileStore(prisma: PrismaClient): CasefileStore {
  return {
    async list(auth, query) {
      assertCanReadCasefiles(auth);

      const where = buildCasefileWhere(auth, query);
      const orderBy = buildOrderBy(query.sort);
      const skip = (query.page - 1) * query.page_size;

      const [rows, total] = await Promise.all([
        prisma.casefile.findMany({
          where,
          orderBy,
          skip,
          take: query.page_size,
          select: {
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
            invoiced_at: true,
            closed_at: true,
            is_flagged: true,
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
          },
        }),
        prisma.casefile.count({ where }),
      ]);

      const adjusterIds = rows.flatMap((row) => row.assignments.map((assignment) => assignment.user_id));
      const adjusters =
        adjusterIds.length > 0
          ? await prisma.user.findMany({
              where: { id: { in: adjusterIds } },
              select: { id: true, username: true, full_name: true },
            })
          : [];
      // V3 lists the adjuster's username; fall back to the full name when a username is missing.
      const adjusterName = new Map(adjusters.map((user) => [String(user.id), user.username?.trim() || user.full_name]));

      return {
        data: rows.map((row) => ({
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
          is_flagged: row.is_flagged,
          row_version: row.row_version,
          updated_at: row.updated_at.toISOString(),
        })),
        meta: { page: query.page, page_size: query.page_size, total },
      };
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
        flag_reason: row.flag_reason,

        received_at: dateOnly(row.received_at),
        insurer_assigned_at: dateOnly(row.insurer_assigned_at),
        invoiced_at: dateOnly(row.invoiced_at),
        invoice_no: row.invoice_no,
        invoice_total: moneyOrNull(row.invoice_total),
        invoice_fee_note: row.invoice_fee_note,
        dispatched_at: dateOnly(row.dispatched_at),
        closed_at: dateOnly(row.closed_at),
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
