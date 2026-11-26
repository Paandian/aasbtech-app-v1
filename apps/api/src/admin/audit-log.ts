import { buildReference } from '../casefiles/store.js';
import { AppError } from '../http/errors.js';

import { redactAuditValue } from './audit.js';

import type { AuthContext } from '../auth/context.js';
import type { Prisma, PrismaClient } from '../generated/prisma/client.js';
import type {
  AdminAuditCasefileRow,
  AdminAuditExportRow,
  AdminAuditListQuery,
  AdminAuditPage,
  AdminAuditRow,
  AdminAuditSecurityRow,
  AdminAuditSource,
} from '@aasb/contracts';

/**
 * The global audit read side (ADM-3). It is deliberately separate from the write helpers in `audit.ts`: this module
 * never mutates. Both tabs are tenant-scoped, redact before the DTO leaves the server, and use the existing indexes on
 * `tenant_id, occurred_at`.
 *
 * The security tab is `audit_event`. The casefile tab is `casefile_event` across every file, not the per-file feed.
 */

export type AdminAuditService = {
  list(auth: AuthContext, query: AdminAuditListQuery): Promise<AdminAuditPage>;
  exportCsv(auth: AuthContext, query: AdminAuditListQuery): Promise<string>;
};

const EXPORT_LIMIT = 10_000;

function asRecord(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function oneLine(value: string, max = 160): string {
  const text = value.replace(/\s+/g, ' ').trim();
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

/** A short, safe summary. It only reads display fields, never a password, secret, token or NRIC. */
function securitySummary(before: unknown, after: unknown): string | null {
  const next = asRecord(after);
  const current = asRecord(before);
  const pick = (key: string): unknown => next?.[key] ?? current?.[key];

  const code = pick('code');
  const name = pick('name');
  if (typeof code === 'string' && typeof name === 'string') return oneLine(`${code} · ${name}`);

  const username = pick('username');
  const fullName = pick('full_name');
  if (typeof username === 'string') {
    return oneLine(typeof fullName === 'string' && fullName.length > 0 ? `${username} · ${fullName}` : username);
  }

  const reason = pick('reason');
  if (typeof reason === 'string') return oneLine(`Reason: ${reason}`);

  const channel = pick('channel');
  if (typeof channel === 'string') return oneLine(`Channel: ${channel}`);

  const fields = next?.['fields'];
  if (Array.isArray(fields) && fields.length > 0) {
    return oneLine(`Changed: ${fields.filter((field): field is string => typeof field === 'string').join(', ')}`);
  }

  return null;
}

/** The casefile tab reuses the per-file vocabulary and adds the payload detail that fits on one line. */
function casefileSummary(payload: unknown): string | null {
  const value = asRecord(payload);
  if (!value) return null;

  const fields = value['fields'];
  if (Array.isArray(fields) && fields.length > 0) {
    return oneLine(`Changed: ${fields.filter((field): field is string => typeof field === 'string').join(', ')}`);
  }

  const originalName = value['original_name'];
  if (typeof originalName === 'string') return oneLine(originalName);

  const comment = value['comment'];
  if (typeof comment === 'string') return oneLine(comment);

  if (value['claim'] !== undefined && value['claim'] !== null) return 'Claim captured';

  const commentId = value['comment_id'];
  if (typeof commentId === 'number') return `Comment #${String(commentId)}`;

  return null;
}

/** Malaysia is UTC+8 all year. `to` is inclusive, so the upper bound is the next local midnight. */
function rangeFor(query: AdminAuditListQuery): { gte?: Date; lt?: Date } {
  const range: { gte?: Date; lt?: Date } = {};
  if (query.from) range.gte = new Date(`${query.from}T00:00:00+08:00`);
  if (query.to) {
    const start = new Date(`${query.to}T00:00:00+08:00`);
    range.lt = new Date(start.getTime() + 24 * 60 * 60 * 1000);
  }
  return range;
}

/** Accepts a numeric id or the AASB reference; the id is always the fourth slash-separated segment. */
export function parseCasefileId(value: string): bigint | null {
  const text = value.trim();
  if (/^\d+$/.test(text)) return BigInt(text);

  const parts = text.split('/');
  const fourth = parts[3];
  if (parts.length >= 4 && fourth !== undefined && /^\d+$/.test(fourth)) return BigInt(fourth);
  return null;
}

function csvCell(value: unknown): string {
  let text = value === null || value === undefined ? '' : String(value);
  // Stop a spreadsheet from treating a user-controlled summary or comment as a formula.
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return /[",\n\r]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

export function createAdminAuditService(prisma: PrismaClient): AdminAuditService {
  async function resolveActorIds(tenantId: bigint, actor: string | undefined): Promise<bigint[] | null> {
    if (!actor) return null;
    const users = await prisma.user.findMany({
      where: {
        tenant_id: tenantId,
        OR: [{ username: { contains: actor } }, { full_name: { contains: actor } }],
      },
      select: { id: true },
      take: 2_000,
    });
    return users.map((user) => user.id);
  }

  async function actorNames(ids: bigint[]): Promise<Map<string, string>> {
    if (ids.length === 0) return new Map();
    const users = await prisma.user.findMany({
      where: { id: { in: ids } },
      select: { id: true, username: true, full_name: true },
    });
    return new Map(users.map((user) => [String(user.id), user.username.trim() || user.full_name || 'Former user']));
  }

  async function casefileReferences(tenantId: bigint, ids: bigint[]): Promise<Map<string, string>> {
    if (ids.length === 0) return new Map();
    const rows = await prisma.casefile.findMany({
      where: { tenant_id: tenantId, id: { in: ids } },
      select: {
        id: true,
        created_at: true,
        department: { select: { name: true } },
        file_classification: { select: { code: true } },
        branch: { select: { code: true } },
      },
    });

    return new Map(
      rows.map((row) => [
        String(row.id),
        buildReference({
          id: row.id,
          created_at: row.created_at,
          departmentName: row.department?.name ?? null,
          classificationCode: row.file_classification?.code ?? null,
          branchCode: row.branch?.code ?? null,
        }),
      ]),
    );
  }

  function securityWhere(
    auth: AuthContext,
    query: AdminAuditListQuery,
    actorIds: bigint[] | null,
  ): Prisma.AuditEventWhereInput {
    const where: Prisma.AuditEventWhereInput = { tenant_id: auth.tenant_id };
    const range = rangeFor(query);
    if (range.gte !== undefined || range.lt !== undefined) where.occurred_at = range;
    if (actorIds !== null) where.actor_user_id = { in: actorIds };
    if (query.code) where.action = { contains: query.code };
    if (query.entity_type) where.entity_type = query.entity_type;
    if (query.entity_id !== undefined) where.entity_id = BigInt(query.entity_id);
    return where;
  }

  function casefileWhere(
    auth: AuthContext,
    query: AdminAuditListQuery,
    actorIds: bigint[] | null,
  ): Prisma.CasefileEventWhereInput {
    const where: Prisma.CasefileEventWhereInput = { tenant_id: auth.tenant_id };
    const range = rangeFor(query);
    if (range.gte !== undefined || range.lt !== undefined) where.occurred_at = range;
    if (actorIds !== null) where.actor_user_id = { in: actorIds };
    if (query.code) where.event_code = { contains: query.code };
    if (query.source) where.source = query.source;
    if (query.casefile) {
      const casefileId = parseCasefileId(query.casefile);
      if (casefileId === null) {
        throw AppError.businessRule('Use a casefile id or an AASB reference such as AA/TPBI/BI/236982/26/KL');
      }
      where.casefile_id = casefileId;
    }
    return where;
  }

  async function loadSecurity(
    auth: AuthContext,
    query: AdminAuditListQuery,
    actorIds: bigint[] | null,
    skip: number,
    take: number,
  ): Promise<AdminAuditSecurityRow[]> {
    const rows = await prisma.auditEvent.findMany({
      where: securityWhere(auth, query, actorIds),
      orderBy: [
        { occurred_at: query.order === 'oldest' ? 'asc' : 'desc' },
        { id: query.order === 'oldest' ? 'asc' : 'desc' },
      ],
      skip,
      take,
      select: {
        id: true,
        action: true,
        entity_type: true,
        entity_id: true,
        actor_user_id: true,
        before: true,
        after: true,
        ip: true,
        user_agent: true,
        occurred_at: true,
      },
    });

    const names = await actorNames([
      ...new Set(rows.flatMap((row) => (row.actor_user_id === null ? [] : [row.actor_user_id]))),
    ]);

    return rows.map((row) => {
      const before = row.before === null ? null : redactAuditValue(row.before);
      const after = row.after === null ? null : redactAuditValue(row.after);
      return {
        kind: 'security',
        id: Number(row.id),
        occurred_at: row.occurred_at.toISOString(),
        actor_user_id: row.actor_user_id === null ? null : Number(row.actor_user_id),
        actor_name: row.actor_user_id === null ? null : (names.get(String(row.actor_user_id)) ?? null),
        action: row.action,
        entity_type: row.entity_type,
        entity_id: row.entity_id === null ? null : Number(row.entity_id),
        source: 'API',
        summary: securitySummary(before, after),
        ip: row.ip,
        user_agent: row.user_agent,
        before,
        after,
      };
    });
  }

  async function loadCasefile(
    auth: AuthContext,
    query: AdminAuditListQuery,
    actorIds: bigint[] | null,
    skip: number,
    take: number,
  ): Promise<AdminAuditCasefileRow[]> {
    const rows = await prisma.casefileEvent.findMany({
      where: casefileWhere(auth, query, actorIds),
      orderBy: [
        { occurred_at: query.order === 'oldest' ? 'asc' : 'desc' },
        { id: query.order === 'oldest' ? 'asc' : 'desc' },
      ],
      skip,
      take,
      select: {
        id: true,
        event_code: true,
        phase_from: true,
        phase_to: true,
        state_from: true,
        state_to: true,
        actor_user_id: true,
        casefile_id: true,
        source: true,
        payload: true,
        occurred_at: true,
      },
    });

    const [names, references] = await Promise.all([
      actorNames([...new Set(rows.flatMap((row) => (row.actor_user_id === null ? [] : [row.actor_user_id])))]),
      casefileReferences(auth.tenant_id, [...new Set(rows.map((row) => row.casefile_id))]),
    ]);

    return rows.map((row) => {
      const payload = row.payload === null ? null : redactAuditValue(row.payload);
      return {
        kind: 'casefile',
        id: Number(row.id),
        occurred_at: row.occurred_at.toISOString(),
        actor_user_id: row.actor_user_id === null ? null : Number(row.actor_user_id),
        actor_name: row.actor_user_id === null ? null : (names.get(String(row.actor_user_id)) ?? null),
        event_code: row.event_code,
        phase_from: row.phase_from as AdminAuditCasefileRow['phase_from'],
        phase_to: row.phase_to as AdminAuditCasefileRow['phase_to'],
        state_from: row.state_from as AdminAuditCasefileRow['state_from'],
        state_to: row.state_to as AdminAuditCasefileRow['state_to'],
        casefile_id: Number(row.casefile_id),
        casefile_reference: references.get(String(row.casefile_id)) ?? `Casefile #${String(row.casefile_id)}`,
        source: row.source as AdminAuditSource,
        summary: casefileSummary(payload),
        payload,
      };
    });
  }

  async function countSecurity(
    auth: AuthContext,
    query: AdminAuditListQuery,
    actorIds: bigint[] | null,
  ): Promise<number> {
    return prisma.auditEvent.count({ where: securityWhere(auth, query, actorIds) });
  }

  async function countCasefile(
    auth: AuthContext,
    query: AdminAuditListQuery,
    actorIds: bigint[] | null,
  ): Promise<number> {
    return prisma.casefileEvent.count({ where: casefileWhere(auth, query, actorIds) });
  }

  async function exportRows(auth: AuthContext, query: AdminAuditListQuery): Promise<AdminAuditExportRow[]> {
    const actorIds = await resolveActorIds(auth.tenant_id, query.actor);
    const rows: AdminAuditRow[] =
      query.tab === 'security'
        ? await loadSecurity(auth, query, actorIds, 0, EXPORT_LIMIT)
        : await loadCasefile(auth, query, actorIds, 0, EXPORT_LIMIT);

    return rows.map((row) =>
      row.kind === 'security'
        ? {
            occurred_at: row.occurred_at,
            actor: row.actor_name ?? 'System',
            action: row.action,
            entity:
              row.entity_type === null
                ? '—'
                : `${row.entity_type}${row.entity_id === null ? '' : ` #${String(row.entity_id)}`}`,
            summary: row.summary ?? '',
            source: row.source,
          }
        : {
            occurred_at: row.occurred_at,
            actor: row.actor_name ?? 'System',
            action: row.event_code,
            entity: row.casefile_reference,
            summary: row.summary ?? '',
            source: row.source,
          },
    );
  }

  return {
    async list(auth, query) {
      const actorIds = await resolveActorIds(auth.tenant_id, query.actor);
      const skip = (query.page - 1) * query.page_size;

      if (query.tab === 'security') {
        // Security rows have no source column; asking for migration or system rows is an honest empty set.
        if (query.source !== undefined && query.source !== 'API') {
          return { data: [], meta: { page: query.page, page_size: query.page_size, total: 0 } };
        }
        const [total, data] = await Promise.all([
          countSecurity(auth, query, actorIds),
          loadSecurity(auth, query, actorIds, skip, query.page_size),
        ]);
        return { data, meta: { page: query.page, page_size: query.page_size, total } };
      }

      const [total, data] = await Promise.all([
        countCasefile(auth, query, actorIds),
        loadCasefile(auth, query, actorIds, skip, query.page_size),
      ]);
      return { data, meta: { page: query.page, page_size: query.page_size, total } };
    },

    async exportCsv(auth, query) {
      if (!auth.roles.includes('super_admin')) {
        throw AppError.forbidden('Only a super administrator can export the audit log');
      }

      const rows = await exportRows(auth, query);
      const header = ['Occurred at', 'Actor', 'Action', 'Entity', 'Summary', 'Source'];
      const lines = [
        header.map(csvCell).join(','),
        ...rows.map((row) =>
          [row.occurred_at, row.actor, row.action, row.entity, row.summary, row.source].map(csvCell).join(','),
        ),
      ];

      // BOM so Excel opens the UTF-8 file correctly; CRLF keeps Windows happy.
      return `\uFEFF${lines.join('\r\n')}\r\n`;
    },
  };
}
