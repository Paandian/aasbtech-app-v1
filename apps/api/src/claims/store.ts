import { buildReference } from '../casefiles/store.js';
import { Prisma } from '../generated/prisma/client.js';
import { AppError } from '../http/errors.js';

import { runClaimCalendarForTenant } from './calendar.js';
import { ensureCurrentMonthForecasts } from './forecast.js';
import { availableClaimTransitions } from './rules.js';
import { canReadClaims, claimScopeWhere } from './scope.js';
import { syncSectionA } from './section-a.js';

import type { AuthContext } from '../auth/context.js';
import type { PrismaClient } from '../generated/prisma/client.js';
import type {
  ClaimAttachment,
  ClaimBookkeeping,
  ClaimBookkeepingQuery,
  ClaimBookkeepingRow,
  ClaimCasefileLookup,
  ClaimCounts,
  ClaimGroupDetail,
  ClaimGroupStatus,
  ClaimGroupSummary,
  ClaimLine,
  ClaimListQuery,
  ClaimMonth,
  ClaimTransitionOption,
} from '@aasb/contracts';

type ClaimMonthString = ClaimMonth;

const DRAFT_STATUSES: readonly string[] = ['PRE-DRAFT', 'DRAFT'];

function userLabel(user: { username: string | null; full_name: string }): string {
  return user.username?.trim() || user.full_name;
}

function nextMonth(month: string): string {
  const start = new Date(`${month}-01T00:00:00.000Z`);
  start.setUTCMonth(start.getUTCMonth() + 1);
  return start.toISOString().slice(0, 7);
}

function previousMonth(month: string): string {
  const start = new Date(`${month}-01T00:00:00.000Z`);
  start.setUTCMonth(start.getUTCMonth() - 1);
  return start.toISOString().slice(0, 7);
}

/** The invoice month still accruing, on the Kuala Lumpur calendar. */
export function currentInvoiceMonth(now = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kuala_Lumpur',
    year: 'numeric',
    month: '2-digit',
  }).formatToParts(now);
  const year = parts.find((part) => part.type === 'year')?.value ?? '';
  const month = parts.find((part) => part.type === 'month')?.value ?? '';
  return `${year}-${month}`;
}

/**
 * Active = last month's invoice month, Current = the accruing month, Pending = older than the processing month.
 * An explicit Month filter narrows that view instead of replacing its contract.
 */
export function claimViewMonth(
  view: string,
  explicitMonth: string | undefined,
  now = new Date(),
): { invoiceMonth: string; processingMonth: string; month: string | { lt: string } | undefined } {
  const invoiceMonth = currentInvoiceMonth(now);
  const processingMonth = previousMonth(invoiceMonth);
  const month =
    explicitMonth !== undefined
      ? undefined
      : view === 'active'
        ? processingMonth
        : view === 'current'
          ? invoiceMonth
          : view === 'pending'
            ? { lt: processingMonth }
            : undefined;
  return { invoiceMonth, processingMonth, month };
}

const DEFAULT_MINIMUM = 20_000;

/** The global minimum is the Section A total only. It is a warning; payroll makes the final decision. */
async function loadMinimumAmount(prisma: PrismaClient, tenantId: bigint): Promise<string> {
  const row = await prisma.setting.findFirst({
    where: { tenant_id: tenantId, key: 'claims.minimum_amount' },
    select: { value: true },
  });
  const raw = row?.value;
  const value = typeof raw === 'number' ? raw : typeof raw === 'string' ? Number(raw) : Number.NaN;
  return (Number.isFinite(value) && value >= 0 ? value : DEFAULT_MINIMUM).toFixed(2);
}

async function loadManualGroupAllowed(prisma: PrismaClient, tenantId: bigint): Promise<boolean> {
  const row = await prisma.setting.findFirst({
    where: { tenant_id: tenantId, key: 'claims.allow_manual_group' },
    select: { value: true },
  });
  return row?.value === true;
}

function money(value: Prisma.Decimal | null): string | null {
  return value === null ? null : value.toFixed(2);
}

function parseAdjFees(note: string | null): string | null {
  if (!note) return null;
  const value = note.trim();
  return /^\d+(\.\d{1,2})?$/.test(value) ? Number(value).toFixed(2) : null;
}

function sumMoney(...values: Array<string | null>): string {
  let total = new Prisma.Decimal(0);
  for (const value of values) {
    if (value !== null) total = total.plus(value);
  }
  return total.toFixed(2);
}

async function adjusterNames(prisma: PrismaClient, ids: bigint[]): Promise<Map<string, string>> {
  if (ids.length === 0) return new Map();
  const users = await prisma.user.findMany({
    where: { id: { in: ids } },
    select: { id: true, username: true, full_name: true },
  });
  return new Map(users.map((user) => [String(user.id), userLabel(user)]));
}

/** Casefile reference and the reference fields a migrated claim line may not have stored yet. */
type CasefileHint = {
  reference: string;
  invoice_no: string | null;
  invoice_amount: string | null;
  adj_fees: string | null;
  place_of_loss: string | null;
  claim_type: string | null;
  file_no: string;
  vehicle_no: string | null;
  insurer_name: string | null;
};

async function casefileHints(prisma: PrismaClient, ids: bigint[]): Promise<Map<string, CasefileHint>> {
  if (ids.length === 0) return new Map();
  const files = await prisma.casefile.findMany({
    where: { id: { in: ids } },
    select: {
      id: true,
      created_at: true,
      invoice_no: true,
      invoice_total: true,
      invoice_fee_note: true,
      place_of_loss: true,
      vehicle_no: true,
      department: { select: { name: true } },
      file_classification: { select: { code: true } },
      branch: { select: { code: true } },
      insurer: { select: { name: true } },
    },
  });
  return new Map(
    files.map((file) => {
      const claimType = [file.department?.name, file.file_classification?.code].filter(Boolean).join('/') || null;
      const adjFees =
        file.invoice_fee_note && /^\d+(\.\d{1,2})?$/.test(file.invoice_fee_note.trim())
          ? Number(file.invoice_fee_note).toFixed(2)
          : null;
      return [
        String(file.id),
        {
          reference: buildReference({
            id: file.id,
            created_at: file.created_at,
            departmentName: file.department?.name ?? null,
            classificationCode: file.file_classification?.code ?? null,
            branchCode: file.branch?.code ?? null,
          }),
          invoice_no: file.invoice_no,
          invoice_amount: file.invoice_total === null ? null : file.invoice_total.toFixed(2),
          adj_fees: adjFees,
          place_of_loss: file.place_of_loss,
          claim_type: claimType,
          file_no: String(file.id),
          vehicle_no: file.vehicle_no,
          insurer_name: file.insurer?.name ?? null,
        },
      ];
    }),
  );
}

type StoredLine = {
  id: bigint;
  group_id: bigint;
  casefile_id: bigint | null;
  section: string;
  source: string;
  line_type: string | null;
  label: string | null;
  rate: Prisma.Decimal | null;
  days: Prisma.Decimal | null;
  amount: Prisma.Decimal;
  invoice_no: string | null;
  invoice_amount: Prisma.Decimal | null;
  adj_fees: Prisma.Decimal | null;
  place_of_loss: string | null;
  claim_type: string | null;
  file_no: string | null;
  vehicle_no: string | null;
  insurer_name: string | null;
  trav_mileage: Prisma.Decimal;
  additional: Prisma.Decimal;
  sd_stamps: Prisma.Decimal;
  medical_report: Prisma.Decimal;
  police_doc: Prisma.Decimal;
  jpj_doc: Prisma.Decimal;
  misc: Prisma.Decimal;
  typing: Prisma.Decimal;
  original_group_id: bigint | null;
  original_line_id: bigint | null;
  moved_from_group_id: bigint | null;
  moved_to_group_id: bigint | null;
  edit_reason: string | null;
};

function storedLine(line: StoredLine, hints: Map<string, CasefileHint>): ClaimLine {
  const hint = line.casefile_id === null ? null : (hints.get(String(line.casefile_id)) ?? null);
  return {
    id: Number(line.id),
    group_id: Number(line.group_id),
    casefile_id: line.casefile_id === null ? null : Number(line.casefile_id),
    casefile_reference: hint?.reference ?? null,
    section: line.section as ClaimLine['section'],
    source: line.source as ClaimLine['source'],
    line_type: line.line_type,
    label: line.label,
    rate: money(line.rate),
    days: line.days === null ? null : line.days.toFixed(2),
    amount: line.amount.toFixed(2),
    invoice_no: line.invoice_no ?? hint?.invoice_no ?? null,
    invoice_amount: money(line.invoice_amount) ?? hint?.invoice_amount ?? null,
    adj_fees: money(line.adj_fees) ?? hint?.adj_fees ?? null,
    place_of_loss: line.place_of_loss ?? hint?.place_of_loss ?? null,
    claim_type: line.claim_type ?? hint?.claim_type ?? null,
    file_no: line.file_no ?? hint?.file_no ?? null,
    vehicle_no: line.vehicle_no ?? hint?.vehicle_no ?? null,
    insurer_name: line.insurer_name ?? hint?.insurer_name ?? null,
    trav_mileage: line.trav_mileage.toFixed(2),
    additional: line.additional.toFixed(2),
    sd_stamps: line.sd_stamps.toFixed(2),
    medical_report: line.medical_report.toFixed(2),
    police_doc: line.police_doc.toFixed(2),
    jpj_doc: line.jpj_doc.toFixed(2),
    misc: line.misc.toFixed(2),
    typing: line.typing.toFixed(2),
    original_group_id: line.original_group_id === null ? null : Number(line.original_group_id),
    original_line_id: line.original_line_id === null ? null : Number(line.original_line_id),
    moved_from_group_id: line.moved_from_group_id === null ? null : Number(line.moved_from_group_id),
    moved_to_group_id: line.moved_to_group_id === null ? null : Number(line.moved_to_group_id),
    edit_reason: line.edit_reason,
  };
}

export type ClaimStore = {
  list(
    auth: AuthContext,
    query: ClaimListQuery,
  ): Promise<{
    data: ClaimGroupSummary[];
    meta: { page: number; page_size: number; total: number };
    counts: ClaimCounts;
  }>;
  get(auth: AuthContext, id: bigint): Promise<ClaimGroupDetail | null>;
  lookupCasefile(auth: AuthContext, casefileId: bigint): Promise<ClaimCasefileLookup | null>;
  transitions(auth: AuthContext, id: bigint): Promise<ClaimTransitionOption[]>;
  attachmentContext(auth: AuthContext, id: bigint): Promise<{ status: ClaimGroupStatus; adjuster_id: bigint } | null>;
  attachmentForDownload(
    auth: AuthContext,
    groupId: bigint,
    attachmentId: bigint,
  ): Promise<{ storage_key: string; original_name: string; mime_type: string | null } | null>;
  tenantName(auth: AuthContext): Promise<string>;
  bookkeeping(auth: AuthContext, query: ClaimBookkeepingQuery, all?: boolean): Promise<ClaimBookkeeping>;
  adjusters(auth: AuthContext, branchId?: bigint): Promise<Array<{ id: number; name: string }>>;
};

export function createClaimStore(prisma: PrismaClient): ClaimStore {
  return {
    async list(auth, query) {
      const scope: Prisma.MonthlyClaimGroupWhereInput = { tenant_id: auth.tenant_id, ...claimScopeWhere(auth) };
      const base: Prisma.MonthlyClaimGroupWhereInput = { ...scope };

      const VIEW_STATUSES: Record<string, string[]> = {
        active: [
          'DRAFT',
          'MANAGER_REVIEW',
          'MANAGER_APPROVED',
          'PAYROLL_CLERK_REVIEW',
          'PAYROLL_CLERK_APPROVED',
          'PAYROLL_MANAGER_REVIEW',
          'QUERIED',
        ],
        current: ['PRE-DRAFT'],
        pending: ['PENDING'],
        paid: ['PAID'],
        rejected: ['REJECTED'],
      };

      /**
       * The tabs are month contracts, not status buckets:
       * - Active is last month's invoice month (October invoices are reviewed in November).
       * - Current is the invoice month still accruing.
       * - Pending is older than the processing month; it never means "not from this month".
       * An explicit Month filter narrows the chosen view instead of overriding its contract.
       */
      const { invoiceMonth, processingMonth, month: viewMonth } = claimViewMonth(query.view, query.month);
      // A forecast must exist for every adjuster with an invoice in the accruing month, not only for whoever clicked
      // Current. Materialise the missing PRE-DRAFT groups before the counts and the page query.
      await ensureCurrentMonthForecasts(prisma, auth.tenant_id, invoiceMonth);
      // Catch up any missed 1/6/9/13 transition before listing; the worker runs the same calendar for idle tenants.
      await runClaimCalendarForTenant(prisma, auth.tenant_id);

      if (query.month) base.month = query.month;
      if (query.adjuster_id !== undefined) base.adjuster_id = BigInt(query.adjuster_id);
      if (query.branch_id !== undefined) base.branch_id = BigInt(query.branch_id);

      if (query.search) {
        const [users, branches] = await Promise.all([
          prisma.user.findMany({
            where: {
              tenant_id: auth.tenant_id,
              OR: [{ username: { contains: query.search } }, { full_name: { contains: query.search } }],
            },
            select: { id: true },
          }),
          prisma.branch.findMany({
            where: { tenant_id: auth.tenant_id, name: { contains: query.search } },
            select: { id: true },
          }),
        ]);
        base.OR = [
          { month: { contains: query.search } },
          { adjuster_id: { in: users.map((user) => user.id) } },
          { branch_id: { in: branches.map((branch) => branch.id) } },
        ];
      }

      const where: Prisma.MonthlyClaimGroupWhereInput = { ...base };
      if (query.view !== 'all') {
        where.status = { in: VIEW_STATUSES[query.view] ?? [] };
        if (viewMonth !== undefined) where.month = viewMonth;
      }
      if (query.status !== undefined) {
        where.status = Array.isArray(query.status) ? { in: query.status } : query.status;
      }

      const skip = (query.page - 1) * query.page_size;

      const [total, rows, statusCounts, activeCount, currentCount, pendingCount] = await Promise.all([
        prisma.monthlyClaimGroup.count({ where }),
        prisma.monthlyClaimGroup.findMany({
          where,
          orderBy: [{ month: 'desc' }, { adjuster_id: 'asc' }, { id: 'asc' }],
          skip,
          take: query.page_size,
          select: {
            id: true,
            adjuster_id: true,
            month: true,
            processing_month: true,
            status: true,
            branch_id: true,
            activated_at: true,
            submitted_at: true,
            stage_due_at: true,
            hold_until: true,
            correction_open: true,
            paid_at: true,
            paid_amount: true,
            row_version: true,
            updated_at: true,
            branch: { select: { name: true } },
          },
        }),
        prisma.monthlyClaimGroup.groupBy({
          by: ['status'],
          where: base,
          _count: { _all: true },
        }),
        prisma.monthlyClaimGroup.count({
          where: {
            ...base,
            status: { in: VIEW_STATUSES['active'] ?? [] },
            ...(query.month === undefined ? { month: processingMonth } : {}),
          },
        }),
        prisma.monthlyClaimGroup.count({
          where: {
            ...base,
            status: { in: VIEW_STATUSES['current'] ?? [] },
            ...(query.month === undefined ? { month: invoiceMonth } : {}),
          },
        }),
        prisma.monthlyClaimGroup.count({
          where: {
            ...base,
            status: { in: VIEW_STATUSES['pending'] ?? [] },
            ...(query.month === undefined ? { month: { lt: processingMonth } } : {}),
          },
        }),
      ]);

      const names = await adjusterNames(prisma, [...new Set(rows.map((row) => row.adjuster_id))]);

      const draftIds = rows.filter((row) => DRAFT_STATUSES.includes(row.status)).map((row) => row.id);
      const frozenIds = rows.filter((row) => !DRAFT_STATUSES.includes(row.status)).map((row) => row.id);

      const [frozen, manual, movedA] = await Promise.all([
        frozenIds.length === 0
          ? Promise.resolve([])
          : prisma.monthlyClaimLine.groupBy({
              by: ['group_id', 'section'],
              where: { group_id: { in: frozenIds }, moved_to_group_id: null },
              _sum: { amount: true },
              _count: { _all: true },
            }),
        draftIds.length === 0
          ? Promise.resolve([])
          : prisma.monthlyClaimLine.groupBy({
              by: ['group_id', 'section'],
              where: { group_id: { in: draftIds }, section: { in: ['B', 'C'] }, moved_to_group_id: null },
              _sum: { amount: true },
              _count: { _all: true },
            }),
        draftIds.length === 0
          ? Promise.resolve([])
          : prisma.monthlyClaimLine.groupBy({
              by: ['group_id'],
              where: {
                group_id: { in: draftIds },
                section: 'A',
                moved_from_group_id: { not: null },
                moved_to_group_id: null,
              },
              _sum: { amount: true },
              _count: { _all: true },
            }),
      ]);

      const derived =
        draftIds.length === 0
          ? []
          : await prisma.$queryRaw<Array<{ id: bigint; line_count: bigint; total: string }>>(Prisma.sql`
              SELECT g.id,
                     COUNT(cc.id) AS line_count,
                     CAST(COALESCE(SUM(
                       COALESCE(cc.mileage, 0) + COALESCE(cc.additional, 0) + COALESCE(cc.sd_stamps, 0) +
                       COALESCE(cc.medical_report, 0) + COALESCE(cc.police_doc, 0) + COALESCE(cc.jpj_doc, 0) +
                       COALESCE(cc.misc, 0) + COALESCE(cc.typing, 0)
                     ), 0) AS CHAR) AS total
              FROM monthly_claim_group g
              LEFT JOIN casefile f
                ON f.tenant_id = g.tenant_id
               AND f.deleted_at IS NULL
               AND f.phase IN ('INVOICING', 'DISPATCH', 'CLOSED')
               AND f.invoiced_at >= STR_TO_DATE(CONCAT(g.month, '-01'), '%Y-%m-%d')
               AND f.invoiced_at < DATE_ADD(STR_TO_DATE(CONCAT(g.month, '-01'), '%Y-%m-%d'), INTERVAL 1 MONTH)
              LEFT JOIN casefile_claim cc ON cc.casefile_id = f.id AND cc.adjuster_id = g.adjuster_id
              WHERE g.id IN (${Prisma.join(draftIds)})
              GROUP BY g.id
            `);

      const frozenByGroup = new Map<string, { a: number; total: number; count: number }>();
      for (const row of frozen) {
        const key = String(row.group_id);
        const entry = frozenByGroup.get(key) ?? { a: 0, total: 0, count: 0 };
        const value = Number(row._sum.amount ?? 0);
        entry.total += value;
        entry.count += row._count._all;
        if (row.section === 'A') entry.a += value;
        frozenByGroup.set(key, entry);
      }

      const manualByGroup = new Map<string, { b: number; c: number; count: number }>();
      for (const row of manual) {
        const key = String(row.group_id);
        const entry = manualByGroup.get(key) ?? { b: 0, c: 0, count: 0 };
        const value = Number(row._sum.amount ?? 0);
        if (row.section === 'B') entry.b += value;
        if (row.section === 'C') entry.c += value;
        entry.count += row._count._all;
        manualByGroup.set(key, entry);
      }

      const derivedByGroup = new Map(derived.map((row) => [String(row.id), row]));
      const movedAByGroup = new Map<string, { amount: number; count: number }>();
      for (const row of movedA) {
        movedAByGroup.set(String(row.group_id), {
          amount: Number(row._sum.amount ?? 0),
          count: row._count._all,
        });
      }
      const minimumAmount = await loadMinimumAmount(prisma, auth.tenant_id);
      const allowManualGroup = await loadManualGroupAllowed(prisma, auth.tenant_id);
      const counts = {
        ...toCounts(statusCounts),
        active: activeCount,
        current: currentCount,
        pending: pendingCount,
        minimum_amount: minimumAmount,
        allow_manual_group: allowManualGroup,
      };

      const data: ClaimGroupSummary[] = rows.map((row) => {
        const isDraft = DRAFT_STATUSES.includes(row.status);
        let sectionATotal: string;
        let totalAmount: string;
        let lineCount: number;

        if (isDraft) {
          const live = derivedByGroup.get(String(row.id));
          const extras = manualByGroup.get(String(row.id));
          const moved = movedAByGroup.get(String(row.id));
          // Section A is derived from the month's invoices plus any Section A lines moved in from PENDING.
          sectionATotal = sumMoney(live ? Number(live.total).toFixed(2) : null, moved ? moved.amount.toFixed(2) : null);
          totalAmount = sumMoney(sectionATotal, extras?.b.toFixed(2) ?? null, extras?.c.toFixed(2) ?? null);
          lineCount = Number(live?.line_count ?? 0n) + (moved?.count ?? 0) + (extras?.count ?? 0);
        } else {
          const stored = frozenByGroup.get(String(row.id));
          sectionATotal = (stored?.a ?? 0).toFixed(2);
          totalAmount = (stored?.total ?? 0).toFixed(2);
          lineCount = stored?.count ?? 0;
        }

        return {
          id: Number(row.id),
          adjuster_id: Number(row.adjuster_id),
          adjuster_name: names.get(String(row.adjuster_id)) ?? `User ${String(row.adjuster_id)}`,
          month: row.month as ClaimMonthString,
          processing_month: (row.processing_month ?? nextMonth(row.month)) as ClaimMonthString,
          status: row.status as ClaimGroupSummary['status'],
          branch_id: row.branch_id === null ? null : Number(row.branch_id),
          branch_name: row.branch?.name ?? null,
          total_amount: totalAmount,
          section_a_total: sectionATotal,
          line_count: lineCount,
          activated_at: row.activated_at?.toISOString() ?? null,
          submitted_at: row.submitted_at?.toISOString() ?? null,
          stage_due_at: row.stage_due_at?.toISOString() ?? null,
          hold_until: row.hold_until?.toISOString() ?? null,
          correction_open: row.correction_open,
          paid_at: row.paid_at?.toISOString() ?? null,
          paid_amount: money(row.paid_amount),
          row_version: row.row_version,
          updated_at: row.updated_at.toISOString(),
        };
      });

      return { data, meta: { page: query.page, page_size: query.page_size, total }, counts };
    },

    async get(auth, id) {
      const group = await prisma.monthlyClaimGroup.findFirst({
        where: { id, tenant_id: auth.tenant_id, ...claimScopeWhere(auth) },
        select: {
          id: true,
          tenant_id: true,
          adjuster_id: true,
          month: true,
          processing_month: true,
          status: true,
          branch_id: true,
          activated_at: true,
          submitted_at: true,
          stage_due_at: true,
          hold_until: true,
          correction_open: true,
          returned_from: true,
          return_reason: true,
          carried_from_month: true,
          carried_forward_at: true,
          paid_at: true,
          paid_amount: true,
          row_version: true,
          updated_at: true,
          legacy_approval: true,
          branch: { select: { name: true } },
        },
      });
      if (!group) return null;

      if (DRAFT_STATUSES.includes(group.status)) {
        await syncSectionA(prisma, group);
      }

      const stored = await prisma.monthlyClaimLine.findMany({
        where: { group_id: id },
        orderBy: { id: 'asc' },
        select: {
          id: true,
          group_id: true,
          casefile_id: true,
          section: true,
          source: true,
          line_type: true,
          label: true,
          rate: true,
          days: true,
          amount: true,
          invoice_no: true,
          invoice_amount: true,
          adj_fees: true,
          place_of_loss: true,
          claim_type: true,
          file_no: true,
          vehicle_no: true,
          insurer_name: true,
          trav_mileage: true,
          additional: true,
          sd_stamps: true,
          medical_report: true,
          police_doc: true,
          jpj_doc: true,
          misc: true,
          typing: true,
          original_group_id: true,
          original_line_id: true,
          moved_from_group_id: true,
          moved_to_group_id: true,
          edit_reason: true,
        },
      });

      const hints = await casefileHints(prisma, [
        ...new Set(stored.flatMap((line) => (line.casefile_id === null ? [] : [line.casefile_id]))),
      ]);
      const storedLines = stored.map((line) => storedLine(line, hints));
      const activeLines = storedLines.filter((line) => line.moved_to_group_id === null);
      const linesA = activeLines.filter((line) => line.section === 'A');
      const linesB = activeLines.filter((line) => line.section === 'B');
      const linesC = activeLines.filter((line) => line.section === 'C');
      const allLines = [...linesA, ...linesB, ...linesC];
      const lineById = new Map(storedLines.map((line) => [String(line.id), line]));

      // Opening the group is the read receipt for its targeted messages.
      await prisma.claimMessage.updateMany({
        where: { group_id: id, to_user_id: auth.user_id, read_at: null },
        data: { read_at: new Date() },
      });

      const [adjuster, notes, receipts, events, messages, attachments] = await Promise.all([
        prisma.user.findUnique({
          where: { id: group.adjuster_id },
          select: { username: true, full_name: true },
        }),
        prisma.monthlyClaimNote.findMany({ where: { group_id: id }, orderBy: { created_at: 'asc' } }),
        prisma.paymentReceipt.findMany({ where: { group_id: id }, orderBy: [{ paid_at: 'asc' }, { id: 'asc' }] }),
        prisma.claimEvent.findMany({
          where: { group_id: id },
          orderBy: [{ occurred_at: 'desc' }, { id: 'desc' }],
          take: 100,
        }),
        prisma.claimMessage.findMany({
          where: { group_id: id },
          orderBy: [{ created_at: 'asc' }, { id: 'asc' }],
        }),
        prisma.monthlyClaimAttachment.findMany({
          where: { group_id: id, deleted_at: null },
          orderBy: [{ uploaded_at: 'desc' }, { id: 'desc' }],
        }),
      ]);

      const personIds = [
        ...new Set([
          ...notes.map((note) => note.user_id),
          ...receipts.map((receipt) => receipt.paid_by),
          ...messages.flatMap((message) => [message.from_user_id, message.to_user_id]),
          ...attachments.flatMap((attachment) => (attachment.uploaded_by === null ? [] : [attachment.uploaded_by])),
          ...events.flatMap((event) => (event.actor_user_id === null ? [] : [event.actor_user_id])),
        ]),
      ];
      const people = await adjusterNames(prisma, personIds);
      const displayName = (userId: bigint): string => people.get(String(userId)) ?? `User ${String(userId)}`;
      const sectionATotal = sumMoney(...linesA.map((line) => line.amount));
      const minimumAmount = await loadMinimumAmount(prisma, auth.tenant_id);

      return {
        id: Number(group.id),
        adjuster_id: Number(group.adjuster_id),
        adjuster_name: adjuster ? userLabel(adjuster) : `User ${String(group.adjuster_id)}`,
        month: group.month as ClaimMonthString,
        processing_month: (group.processing_month ?? nextMonth(group.month)) as ClaimMonthString,
        status: group.status as ClaimGroupDetail['status'],
        branch_id: group.branch_id === null ? null : Number(group.branch_id),
        branch_name: group.branch?.name ?? null,
        total_amount: sumMoney(...allLines.map((line) => line.amount)),
        section_a_total: sectionATotal,
        line_count: allLines.length,
        activated_at: group.activated_at?.toISOString() ?? null,
        submitted_at: group.submitted_at?.toISOString() ?? null,
        stage_due_at: group.stage_due_at?.toISOString() ?? null,
        hold_until: group.hold_until?.toISOString() ?? null,
        correction_open: group.correction_open,
        returned_from: group.returned_from as ClaimGroupDetail['returned_from'],
        return_reason: group.return_reason,
        carried_from_month: group.carried_from_month as ClaimMonthString | null,
        carried_forward_at: group.carried_forward_at?.toISOString() ?? null,
        paid_at: group.paid_at?.toISOString() ?? null,
        paid_amount: money(group.paid_amount),
        row_version: group.row_version,
        updated_at: group.updated_at.toISOString(),
        legacy_approval: group.legacy_approval,
        minimum_amount: minimumAmount,
        below_minimum: Number(sectionATotal) < Number(minimumAmount),
        lines_a: linesA,
        lines_b: linesB,
        lines_c: linesC,
        notes: notes.map((note) => ({
          id: Number(note.id),
          user_id: Number(note.user_id),
          user_name: displayName(note.user_id),
          body: note.body,
          created_at: note.created_at.toISOString(),
        })),
        receipts: receipts.map((receipt) => ({
          id: Number(receipt.id),
          receipt_no: receipt.receipt_no,
          amount: receipt.amount.toFixed(2),
          paid_at: receipt.paid_at.toISOString(),
          paid_by: Number(receipt.paid_by),
          paid_by_name: displayName(receipt.paid_by),
          status: receipt.status as 'ACTIVE' | 'CANCELLED',
          cancelled_at: receipt.cancelled_at?.toISOString() ?? null,
          cancel_reason: receipt.cancel_reason,
          notes: receipt.notes,
          created_at: receipt.created_at.toISOString(),
        })),
        messages: messages.map((message) => {
          const line = message.line_id === null ? null : (lineById.get(String(message.line_id)) ?? null);
          return {
            id: Number(message.id),
            from_user_id: Number(message.from_user_id),
            from_user_name: displayName(message.from_user_id),
            to_user_id: Number(message.to_user_id),
            to_user_name: displayName(message.to_user_id),
            section: message.section as 'B' | 'C' | null,
            line_id: message.line_id === null ? null : Number(message.line_id),
            line_label: line ? (line.label ?? line.casefile_reference ?? `Line ${String(line.id)}`) : null,
            body: message.body,
            created_at: message.created_at.toISOString(),
            read_at: message.read_at?.toISOString() ?? null,
          };
        }),
        attachments: attachments.map((attachment) => ({
          id: Number(attachment.id),
          line_id: attachment.line_id === null ? null : Number(attachment.line_id),
          kind: attachment.kind as ClaimAttachment['kind'],
          category: attachment.category,
          original_name: attachment.original_name,
          mime_type: attachment.mime_type,
          size_bytes: attachment.size_bytes === null ? null : Number(attachment.size_bytes),
          uploaded_by: attachment.uploaded_by === null ? null : Number(attachment.uploaded_by),
          uploaded_by_name: attachment.uploaded_by === null ? null : displayName(attachment.uploaded_by),
          uploaded_at: attachment.uploaded_at.toISOString(),
        })),
        events: events.map((event) => ({
          id: Number(event.id),
          event_code: event.event_code,
          actor_user_id: event.actor_user_id === null ? null : Number(event.actor_user_id),
          actor_name: event.actor_user_id === null ? null : displayName(event.actor_user_id),
          source: event.source as 'API' | 'SYSTEM' | 'MIGRATION',
          payload: event.payload,
          occurred_at: event.occurred_at.toISOString(),
        })),
      };
    },

    async lookupCasefile(auth, casefileId) {
      if (!canReadClaims(auth)) throw AppError.forbidden('You do not have access to monthly claims');

      const file = await prisma.casefile.findFirst({
        where: { id: casefileId, tenant_id: auth.tenant_id, deleted_at: null },
        select: {
          id: true,
          created_at: true,
          vehicle_no: true,
          invoice_no: true,
          invoice_total: true,
          invoice_fee_note: true,
          place_of_loss: true,
          department: { select: { name: true } },
          file_classification: { select: { code: true } },
          branch: { select: { code: true } },
          insurer: { select: { name: true } },
        },
      });
      if (!file) return null;

      const previous = await prisma.monthlyClaimLine.findFirst({
        where: { casefile_id: casefileId },
        orderBy: { id: 'desc' },
        select: { group: { select: { id: true, month: true } } },
      });

      return {
        casefile_id: Number(file.id),
        casefile_reference: buildReference({
          id: file.id,
          created_at: file.created_at,
          departmentName: file.department?.name ?? null,
          classificationCode: file.file_classification?.code ?? null,
          branchCode: file.branch?.code ?? null,
        }),
        claim_type: [file.department?.name, file.file_classification?.code].filter(Boolean).join('/') || null,
        file_no: String(file.id),
        vehicle_no: file.vehicle_no,
        insurer_name: file.insurer?.name ?? null,
        invoice_no: file.invoice_no,
        invoice_amount: money(file.invoice_total),
        adj_fees: parseAdjFees(file.invoice_fee_note),
        place_of_loss: file.place_of_loss,
        existing_group_id: previous ? Number(previous.group.id) : null,
        existing_month: previous ? (previous.group.month as ClaimMonth) : null,
      };
    },

    async transitions(auth, id) {
      const group = await prisma.monthlyClaimGroup.findFirst({
        where: { id, tenant_id: auth.tenant_id, ...claimScopeWhere(auth) },
        select: { status: true, adjuster_id: true, correction_open: true, returned_from: true },
      });
      if (!group) throw AppError.notFound('Monthly claim group not found');
      const options = availableClaimTransitions(auth, {
        status: group.status as ClaimGroupStatus,
        adjuster_id: group.adjuster_id,
      });
      // The submit action goes back to the stage that opened the correction, not always to the manager.
      if (
        group.status === 'DRAFT' &&
        group.correction_open &&
        (group.returned_from === 'MANAGER_REVIEW' || group.returned_from === 'PAYROLL_CLERK_REVIEW')
      ) {
        const label =
          group.returned_from === 'PAYROLL_CLERK_REVIEW' ? 'Resubmit to payroll clerk' : 'Resubmit to manager';
        return options.map((option) => (option.status === 'MANAGER_REVIEW' ? { ...option, label } : option));
      }
      return options;
    },

    async attachmentContext(auth, id) {
      if (!canReadClaims(auth)) throw AppError.forbidden('You do not have access to monthly claims');
      const group = await prisma.monthlyClaimGroup.findFirst({
        where: { id, tenant_id: auth.tenant_id, ...claimScopeWhere(auth) },
        select: { status: true, adjuster_id: true },
      });
      return group === null ? null : { status: group.status as ClaimGroupStatus, adjuster_id: group.adjuster_id };
    },

    async attachmentForDownload(auth, groupId, attachmentId) {
      if (!canReadClaims(auth)) throw AppError.forbidden('You do not have access to monthly claims');
      return prisma.monthlyClaimAttachment.findFirst({
        where: {
          id: attachmentId,
          group_id: groupId,
          deleted_at: null,
          group: { tenant_id: auth.tenant_id, ...claimScopeWhere(auth) },
        },
        select: { storage_key: true, original_name: true, mime_type: true },
      });
    },

    async tenantName(auth) {
      const tenant = await prisma.tenant.findUnique({
        where: { id: auth.tenant_id },
        select: { name: true },
      });
      return tenant?.name ?? 'AASB';
    },

    async bookkeeping(auth, query, all = false) {
      if (!canReadClaims(auth)) throw AppError.forbidden('You do not have access to monthly claims');

      const where: Prisma.MonthlyClaimGroupWhereInput = {
        tenant_id: auth.tenant_id,
        ...claimScopeWhere(auth),
      };
      if (query.view === 'paid') where.status = 'PAID';
      if (query.view === 'outstanding') where.status = 'PENDING';
      if (query.view === 'all') where.status = { in: ['PAID', 'PENDING'] };
      if (query.month_from !== undefined || query.month_to !== undefined) {
        where.month = {
          ...(query.month_from === undefined ? {} : { gte: query.month_from }),
          ...(query.month_to === undefined ? {} : { lte: query.month_to }),
        };
      }
      if (query.adjuster_id !== undefined) where.adjuster_id = BigInt(query.adjuster_id);
      if (query.branch_id !== undefined) where.branch_id = BigInt(query.branch_id);
      if (query.search !== undefined) {
        const [users, branches] = await Promise.all([
          prisma.user.findMany({
            where: {
              tenant_id: auth.tenant_id,
              OR: [{ username: { contains: query.search } }, { full_name: { contains: query.search } }],
            },
            select: { id: true },
          }),
          prisma.branch.findMany({
            where: { tenant_id: auth.tenant_id, name: { contains: query.search } },
            select: { id: true },
          }),
        ]);
        where.OR = [
          { month: { contains: query.search } },
          { adjuster_id: { in: users.map((user) => user.id) } },
          { branch_id: { in: branches.map((branch) => branch.id) } },
          { receipts: { some: { receipt_no: { contains: query.search } } } },
        ];
      }

      const skip = (query.page - 1) * query.page_size;
      const [total, allGroups] = await Promise.all([
        prisma.monthlyClaimGroup.count({ where }),
        prisma.monthlyClaimGroup.findMany({
          where,
          select: { id: true, paid_amount: true },
        }),
      ]);

      if (total === 0) {
        return {
          data: [],
          totals: { claim_total: '0.00', paid_total: '0.00', outstanding_total: '0.00' },
          meta: { page: 1, page_size: query.page_size, total: 0 },
        };
      }

      const sums = await prisma.monthlyClaimLine.groupBy({
        by: ['group_id'],
        where: {
          group_id: { in: allGroups.map((group) => group.id) },
          moved_to_group_id: null,
        },
        _sum: { amount: true },
      });
      const totalByGroup = new Map(sums.map((row) => [String(row.group_id), Number(row._sum.amount ?? 0)]));

      let claimTotal = 0;
      let paidTotal = 0;
      let outstandingTotal = 0;
      for (const group of allGroups) {
        const claim = totalByGroup.get(String(group.id)) ?? 0;
        const paid = Number(group.paid_amount ?? 0);
        claimTotal += claim;
        paidTotal += paid;
        outstandingTotal += Math.max(claim - paid, 0);
      }

      const groups = await prisma.monthlyClaimGroup.findMany({
        where,
        orderBy: [{ month: 'desc' }, { adjuster_id: 'asc' }],
        ...(all ? {} : { skip, take: query.page_size }),
        select: {
          id: true,
          month: true,
          status: true,
          adjuster_id: true,
          branch_id: true,
          paid_at: true,
          paid_amount: true,
          branch: { select: { name: true } },
          receipts: {
            where: { status: 'ACTIVE' },
            orderBy: [{ paid_at: 'desc' }, { id: 'desc' }],
            take: 1,
            select: { receipt_no: true, paid_at: true },
          },
          attachments: {
            where: { kind: 'PAYMENT_PROOF', deleted_at: null },
            select: { id: true },
            take: 1,
          },
        },
      });
      const names = await adjusterNames(prisma, [...new Set(groups.map((group) => group.adjuster_id))]);

      const data: ClaimBookkeepingRow[] = groups.map((group) => {
        const total = totalByGroup.get(String(group.id)) ?? 0;
        const paid = Number(group.paid_amount ?? 0);
        const receipt = group.receipts[0] ?? null;
        return {
          id: Number(group.id),
          month: group.month as ClaimMonthString,
          adjuster_id: Number(group.adjuster_id),
          adjuster_name: names.get(String(group.adjuster_id)) ?? `User ${String(group.adjuster_id)}`,
          branch_id: group.branch_id === null ? null : Number(group.branch_id),
          branch_name: group.branch?.name ?? null,
          status: group.status as ClaimBookkeepingRow['status'],
          claim_total: total.toFixed(2),
          amount_payable: total.toFixed(2),
          paid_amount: paid.toFixed(2),
          receipt_no: receipt?.receipt_no ?? null,
          paid_at: (group.paid_at ?? receipt?.paid_at)?.toISOString() ?? null,
          payment_proof: group.attachments.length > 0,
        };
      });

      return {
        data,
        totals: {
          claim_total: claimTotal.toFixed(2),
          paid_total: paidTotal.toFixed(2),
          outstanding_total: outstandingTotal.toFixed(2),
        },
        meta: { page: all ? 1 : query.page, page_size: query.page_size, total },
      };
    },

    async adjusters(auth, branchId) {
      const users = await prisma.user.findMany({
        where: {
          tenant_id: auth.tenant_id,
          is_active: true,
          deleted_at: null,
          user_roles: { some: { role: { code: 'adjuster' } } },
          ...(branchId === undefined ? {} : { user_branches: { some: { branch_id: branchId } } }),
        },
        select: { id: true, username: true, full_name: true },
      });
      return users
        .map((user) => ({ id: Number(user.id), name: userLabel(user) }))
        .sort((left, right) => left.name.localeCompare(right.name));
    },
  };
}

function toCounts(
  rows: Array<{ status: string; _count: { _all: number } }>,
): Omit<ClaimCounts, 'minimum_amount' | 'allow_manual_group'> {
  const count = (status: string): number => rows.find((row) => row.status === status)?._count._all ?? 0;
  return {
    total: rows.reduce((sum, row) => sum + row._count._all, 0),
    active:
      count('DRAFT') +
      count('MANAGER_REVIEW') +
      count('MANAGER_APPROVED') +
      count('PAYROLL_CLERK_REVIEW') +
      count('PAYROLL_CLERK_APPROVED') +
      count('PAYROLL_MANAGER_REVIEW') +
      count('QUERIED'),
    current: count('PRE-DRAFT'),
    draft: count('PRE-DRAFT') + count('DRAFT'),
    pending_manager: count('MANAGER_REVIEW'),
    pending_payroll_clerk: count('MANAGER_APPROVED') + count('PAYROLL_CLERK_REVIEW'),
    pending_payroll_manager: count('PAYROLL_CLERK_APPROVED') + count('PAYROLL_MANAGER_REVIEW'),
    queried: count('QUERIED'),
    rejected: count('REJECTED'),
    paid: count('PAID'),
    pending: count('PENDING'),
    transferred: count('TRANSFERRED'),
  };
}
