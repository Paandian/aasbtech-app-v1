import { AppError } from '../http/errors.js';
import { DEFAULT_MAINTENANCE_MESSAGE, MAINTENANCE_KEYS } from '../system/maintenance.js';

import { recordAdminAudit } from './audit.js';

import type { AuthContext } from '../auth/context.js';
import type { Prisma, PrismaClient } from '../generated/prisma/client.js';
import type { MailSettings } from '../mail/settings.js';
import type { MaintenanceService } from '../system/maintenance.js';
import type { AdminRequestContext } from './users.js';
import type {
  AdminSetting,
  AdminSettingGroup,
  AdminSettingGroupView,
  AdminSettings,
  AdminSettingsUpdate,
} from '@aasb/contracts';
import type { Logger } from 'pino';

/**
 * The typed settings registry. Keys are defined here, never accepted from the client; the update schema in the
 * contracts package already rejects an unknown key. Secrets are deliberately absent: SMTP credentials live only in the
 * deployment environment (D6).
 */

type SettingDefinition = {
  key: string;
  group: AdminSettingGroup;
  label: string;
  type: AdminSetting['type'];
  default: unknown;
  hint: string | null;
  min: number | null;
  max: number | null;
};

export const SETTING_DEFINITIONS: readonly SettingDefinition[] = [
  {
    key: 'maintenance.enabled',
    group: 'maintenance',
    label: 'Maintenance mode',
    type: 'boolean',
    default: false,
    hint: 'Blocks normal API use for everyone except super administrators. Sign-in and password reset stay available.',
    min: null,
    max: null,
  },
  {
    key: 'maintenance.message',
    group: 'maintenance',
    label: 'Maintenance message',
    type: 'string',
    default: DEFAULT_MAINTENANCE_MESSAGE,
    hint: 'Shown on the sign-in page and in the global banner while maintenance is active.',
    min: null,
    max: 500,
  },
  {
    key: 'maintenance.starts_at',
    group: 'maintenance',
    label: 'Starts at',
    type: 'datetime',
    default: null,
    hint: 'Leave empty to start immediately when maintenance is enabled.',
    min: null,
    max: null,
  },
  {
    key: 'maintenance.ends_at',
    group: 'maintenance',
    label: 'Ends at',
    type: 'datetime',
    default: null,
    hint: 'Leave empty for no scheduled end.',
    min: null,
    max: null,
  },
  {
    key: 'email.test_recipient',
    group: 'email',
    label: 'Default test recipient',
    type: 'email',
    default: '',
    hint: 'Used by the Email page when no recipient is typed. SMTP credentials remain deployment secrets.',
    min: null,
    max: null,
  },
  {
    key: 'claims.manager_review_days',
    group: 'claims',
    label: 'Manager review days',
    type: 'number',
    default: 3,
    hint: 'Manager forward day is derived as adjuster lock day + this value (6 + 3 = 9).',
    min: 0,
    max: 60,
  },
  {
    key: 'claims.payroll_review_days',
    group: 'claims',
    label: 'Payroll review days',
    type: 'number',
    default: 4,
    hint: 'Payroll forward day is derived as manager forward day + this value (9 + 4 = 13).',
    min: 0,
    max: 60,
  },
  {
    key: 'claims.minimum_amount',
    group: 'claims',
    label: 'Minimum claim amount (RM)',
    type: 'number',
    default: 20_000,
    hint: 'Global warning threshold for the amount payable in an active month. Payroll makes the final approve/PENDING decision.',
    min: 0,
    max: 1_000_000_000,
  },
  {
    key: 'claims.adjuster_lock_day',
    group: 'claims',
    label: 'Adjuster lock day',
    type: 'number',
    default: 6,
    hint: 'Day of the processing month when the adjuster is locked and the manager review starts.',
    min: 1,
    max: 28,
  },
  {
    key: 'claims.allow_manual_group',
    group: 'claims',
    label: 'Allow missing claim group creation',
    type: 'boolean',
    default: false,
    hint: 'Shows the admin-only "Create missing group" action on the claims page. Normal groups are created automatically.',
    min: null,
    max: null,
  },
  {
    key: 'claims.correction_hours',
    group: 'claims',
    label: 'Correction window (hours)',
    type: 'number',
    default: 24,
    hint: 'How long the adjuster has after an unlock, and the fresh review window after resubmission.',
    min: 1,
    max: 720,
  },
  {
    key: 'notifications.enabled',
    group: 'notifications',
    label: 'Notifications enabled',
    type: 'boolean',
    default: true,
    hint: 'When off, no bell or email notification is queued for claim messages and corrections.',
    min: null,
    max: null,
  },
  {
    key: 'jobs.merimen.enabled',
    group: 'jobs',
    label: 'Merimen integration scheduler',
    type: 'boolean',
    default: false,
    hint: 'Enables the Merimen integration scheduler when the SFTP connector is deployed. Keep off in development and until UAT is complete.',
    min: null,
    max: null,
  },
  {
    key: 'jobs.merimen.processed_days',
    group: 'jobs',
    label: 'Keep processed CSVs (days)',
    type: 'number',
    default: 90,
    hint: 'Processed Merimen files older than this are removed by housekeeping. 0 removes them on the next run.',
    min: 0,
    max: 3_650,
  },
  {
    key: 'jobs.merimen.error_days',
    group: 'jobs',
    label: 'Keep error CSVs (days)',
    type: 'number',
    default: 180,
    hint: 'Rejected Merimen files are kept longer than processed files so support can read them.',
    min: 0,
    max: 3_650,
  },
  {
    key: 'jobs.merimen.raw_days',
    group: 'jobs',
    label: 'Keep raw CSV copies (days)',
    type: 'number',
    default: 365,
    hint: 'The stored copy of each received file; deleting it does not affect the casefile or the batch history.',
    min: 0,
    max: 3_650,
  },
  {
    key: 'jobs.merimen.row_days',
    group: 'jobs',
    label: 'Keep decided rows (days)',
    type: 'number',
    default: 365,
    hint: 'Approved and rejected integration rows older than this are removed; pending rows are never touched.',
    min: 0,
    max: 3_650,
  },
  {
    key: 'jobs.tat_alerts.enabled',
    group: 'jobs',
    label: 'TAT midnight notification',
    type: 'boolean',
    default: false,
    hint: 'Queues one overdue-file digest per adjuster and branch manager after midnight (Malaysia). Keep off in development and until UAT is complete.',
    min: null,
    max: null,
  },
  {
    key: 'jobs.claims.enabled',
    group: 'jobs',
    label: 'Claims calendar',
    type: 'boolean',
    default: true,
    hint: 'Runs the automatic 1/6/9/13 monthly claim transitions from the worker and the claims-list catch-up. Keep off during UAT and turn it on at go-live.',
    min: null,
    max: null,
  },
];

const GROUPS: ReadonlyArray<Omit<AdminSettingGroupView, 'settings'>> = [
  {
    code: 'maintenance',
    title: 'Maintenance',
    description: 'Pause the service for everyone except super administrators while keeping sign-in available.',
  },
  {
    code: 'email',
    title: 'Email',
    description: 'The mail transport is deployment-configured; this page can test it and store a default recipient.',
  },
  {
    code: 'claims',
    title: 'Claim settings',
    description:
      'Minimum amount, correction window and the 1/6/9/13 review calendar. Forward days are derived from the lock/review days.',
  },
  {
    code: 'notifications',
    title: 'Notifications',
    description: 'The global bell and email outbox share one switch.',
  },
  {
    code: 'jobs',
    title: 'Scheduled jobs',
    description: 'Integration and midnight notification jobs stay off until an administrator turns them on.',
  },
];

export type AdminSettingsService = {
  get(auth: AuthContext): Promise<AdminSettings>;
  update(auth: AuthContext, input: AdminSettingsUpdate, context: AdminRequestContext): Promise<AdminSettings>;
};

export type AdminSettingsServiceDeps = {
  logger: Logger;
  maintenance: MaintenanceService;
  accessTtlSeconds: number;
  refreshTtlDays: number;
  passwordResetTtlMinutes: number;
  mail: MailSettings;
  release: string;
  webUrl: string;
};

function asString(value: unknown): string | null {
  return typeof value === 'string' && value.trim().length > 0 ? value : null;
}

export function createAdminSettingsService(prisma: PrismaClient, deps: AdminSettingsServiceDeps): AdminSettingsService {
  async function readRows(tenantId: bigint) {
    return prisma.setting.findMany({
      where: { tenant_id: tenantId, key: { in: SETTING_DEFINITIONS.map((definition) => definition.key) } },
      select: { id: true, key: true, value: true, updated_at: true },
    });
  }

  function buildView(
    rows: Array<{ key: string; value: Prisma.JsonValue; updated_at: Date }>,
    maintenance: AdminSettings['maintenance'],
  ): AdminSettings {
    const values = new Map(rows.map((row) => [row.key, row.value]));
    const groups = GROUPS.map((group) => ({
      ...group,
      settings: SETTING_DEFINITIONS.filter((definition) => definition.group === group.code).map((definition) => ({
        key: definition.key,
        group: definition.group,
        label: definition.label,
        type: definition.type,
        value: values.has(definition.key) ? values.get(definition.key) : definition.default,
        default: definition.default,
        hint: definition.hint,
        min: definition.min,
        max: definition.max,
        read_only: false,
      })),
    }));

    const latest = rows.reduce<Date | null>(
      (max, row) => (max === null || row.updated_at > max ? row.updated_at : max),
      null,
    );

    return {
      groups,
      maintenance,
      effective: {
        access_token_minutes: Math.round(deps.accessTtlSeconds / 60),
        refresh_days: deps.refreshTtlDays,
        password_reset_minutes: deps.passwordResetTtlMinutes,
        mail_transport: deps.mail.transport,
        mail_from: deps.mail.from,
        web_url: deps.webUrl,
        release: deps.release,
        node: process.version,
      },
      updated_at: latest === null ? null : latest.toISOString(),
    };
  }

  async function requireSettings(tenantId: bigint): Promise<AdminSettings> {
    const rows = await readRows(tenantId);
    const maintenance = await deps.maintenance.get(tenantId);
    return buildView(rows, maintenance);
  }

  return {
    async get(auth) {
      return requireSettings(auth.tenant_id);
    },

    async update(auth, input, context) {
      const beforeRows = await readRows(auth.tenant_id);
      const before = new Map(beforeRows.map((row) => [row.key, row.value]));
      const beforeAudit: Record<string, unknown> = {};
      const afterAudit: Record<string, unknown> = {};

      for (const [key, value] of Object.entries(input)) {
        if (value === undefined) continue;
        const definition = SETTING_DEFINITIONS.find((entry) => entry.key === key);
        if (!definition) throw AppError.businessRule(`Unknown setting: ${key}`);

        const stored = value === null ? '' : value;
        beforeAudit[key] = before.get(key) ?? null;
        afterAudit[key] = stored;
        const existing = beforeRows.find((row) => row.key === key);
        if (existing) {
          await prisma.setting.update({
            where: { id: existing.id },
            data: { value: stored as Prisma.InputJsonValue, updated_by: auth.user_id },
          });
        } else {
          await prisma.setting.create({
            data: {
              tenant_id: auth.tenant_id,
              key,
              value: stored as Prisma.InputJsonValue,
              updated_by: auth.user_id,
            },
          });
        }
      }

      // A maintenance change must be visible to the guard immediately in this process.
      if (Object.keys(afterAudit).some((key) => (MAINTENANCE_KEYS as readonly string[]).includes(key))) {
        deps.maintenance.invalidate(auth.tenant_id);
      }

      await recordAdminAudit(prisma, deps.logger, {
        tenant_id: auth.tenant_id,
        actor_user_id: auth.user_id,
        action: 'ADMIN_SETTING_UPDATED',
        entity_type: 'setting',
        entity_id: null,
        ip: context.ip,
        user_agent: context.user_agent,
        before: beforeAudit,
        after: afterAudit,
      });

      return requireSettings(auth.tenant_id);
    },
  };
}

/** The email page uses the same stored test recipient without duplicating the registry. */
export function defaultTestRecipient(settings: AdminSettings): string | null {
  const emailGroup = settings.groups.find((group) => group.code === 'email');
  const recipient = emailGroup?.settings.find((setting) => setting.key === 'email.test_recipient')?.value;
  return asString(recipient);
}
