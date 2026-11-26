import { AppError } from '../http/errors.js';

import type { AuthContext } from '../auth/context.js';
import type { PrismaClient } from '../generated/prisma/client.js';
import type { AdminMaintenanceState, PublicMaintenance } from '@aasb/contracts';
import type { NextFunction, Request, RequestHandler, Response } from 'express';

/**
 * Maintenance is the one setting that has to be read by the application itself, not only by the settings screen. The
 * reader is cached for a few seconds so an authenticated request does not add a settings query, and the settings update
 * clears the cache in the process that made the change.
 *
 * The window is inclusive of `starts_at` and exclusive of `ends_at`; both are stored as UTC ISO instants.
 */
export const MAINTENANCE_KEYS = [
  'maintenance.enabled',
  'maintenance.message',
  'maintenance.starts_at',
  'maintenance.ends_at',
] as const;

export const DEFAULT_MAINTENANCE_MESSAGE =
  'The system is temporarily unavailable for scheduled maintenance. Please try again shortly.';

const CACHE_MS = 5_000;

type Cached = { state: AdminMaintenanceState; expiresAt: number };

export type MaintenanceService = {
  get(tenantId: bigint): Promise<AdminMaintenanceState>;
  invalidate(tenantId?: bigint): void;
  /** Resolve the tenant for the unauthenticated sign-in banner. This deployment has one active tenant today. */
  forPublic(): Promise<PublicMaintenance>;
};

export function createMaintenanceService(prisma: PrismaClient): MaintenanceService {
  const cache = new Map<string, Cached>();

  async function load(tenantId: bigint): Promise<AdminMaintenanceState> {
    const rows = await prisma.setting.findMany({
      where: { tenant_id: tenantId, key: { in: [...MAINTENANCE_KEYS] } },
      select: { key: true, value: true },
    });
    const values = new Map(rows.map((row) => [row.key, row.value]));

    const enabled = values.get('maintenance.enabled') === true;
    const messageValue = values.get('maintenance.message');
    const message =
      typeof messageValue === 'string' && messageValue.trim().length > 0
        ? messageValue.trim()
        : DEFAULT_MAINTENANCE_MESSAGE;
    const startsValue = values.get('maintenance.starts_at');
    const endsValue = values.get('maintenance.ends_at');
    const startsAt = typeof startsValue === 'string' && startsValue.length > 0 ? startsValue : null;
    const endsAt = typeof endsValue === 'string' && endsValue.length > 0 ? endsValue : null;

    const now = Date.now();
    const startMs = startsAt === null ? null : Date.parse(startsAt);
    const endMs = endsAt === null ? null : Date.parse(endsAt);
    const beforeStart = startMs !== null && Number.isFinite(startMs) && now < startMs;
    const afterEnd = endMs !== null && Number.isFinite(endMs) && now >= endMs;
    const active = enabled && !beforeStart && !afterEnd;

    return {
      enabled,
      active,
      state: !enabled ? 'off' : beforeStart ? 'scheduled' : afterEnd ? 'expired' : 'active',
      message,
      starts_at: startsAt,
      ends_at: endsAt,
    };
  }

  async function get(tenantId: bigint): Promise<AdminMaintenanceState> {
    const key = String(tenantId);
    const cached = cache.get(key);
    if (cached && cached.expiresAt > Date.now()) return cached.state;

    const state = await load(tenantId);
    cache.set(key, { state, expiresAt: Date.now() + CACHE_MS });
    return state;
  }

  async function forPublic(): Promise<PublicMaintenance> {
    const tenant = await prisma.tenant.findFirst({
      where: { status: 'ACTIVE' },
      orderBy: { id: 'asc' },
      select: { id: true },
    });
    if (!tenant) {
      return {
        enabled: false,
        active: false,
        state: 'off',
        message: DEFAULT_MAINTENANCE_MESSAGE,
        starts_at: null,
        ends_at: null,
      };
    }
    return get(tenant.id);
  }

  return {
    get,

    invalidate(tenantId) {
      if (tenantId === undefined) cache.clear();
      else cache.delete(String(tenantId));
    },

    forPublic,
  };
}

/**
 * Blocks every authenticated feature route for non-super users while maintenance is active. Super administrators pass
 * through so they can open the settings page and turn it off. Health, sign-in, refresh, reset and the public banner are
 * mounted before this guard and stay available.
 */
export function maintenanceGuard(maintenance: MaintenanceService): RequestHandler {
  return (req: Request, _res: Response, next: NextFunction) => {
    const auth: AuthContext | undefined = req.auth;
    if (!auth) {
      next();
      return;
    }
    if (auth.roles.includes('super_admin')) {
      next();
      return;
    }

    void maintenance
      .get(auth.tenant_id)
      .then((state) => {
        if (state.active) throw AppError.maintenance(state.message);
        next();
      })
      .catch((error: unknown) => next(error));
  };
}
