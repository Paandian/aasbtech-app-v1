import { Router } from 'express';

import { AppError } from '../http/errors.js';

import type { AdminTenantService } from '../admin/tenant.js';
import type { BulletinService } from '../bulletins/service.js';
import type { MaintenanceService } from './maintenance.js';
import type { RequestHandler } from 'express';

/**
 * A small fixed-window limiter for the anonymous bulletin read. It lives in memory, like the sign-in lockout, so a
 * multi-process deployment needs the shared limiter that belongs with staging hardening.
 */
const WINDOW_MS = 60_000;
const MAX_HITS = 60;
const hits = new Map<string, { count: number; reset_at: number }>();

const limitPublicBulletins: RequestHandler = (req, res, next) => {
  const at = Date.now();
  if (hits.size > 10_000) {
    for (const [key, entry] of hits) if (entry.reset_at <= at) hits.delete(key);
  }

  const key = req.ip ?? 'unknown';
  const entry = hits.get(key);
  if (!entry || entry.reset_at <= at) {
    hits.set(key, { count: 1, reset_at: at + WINDOW_MS });
    next();
    return;
  }

  if (entry.count >= MAX_HITS) {
    res.setHeader('Retry-After', String(Math.max(1, Math.ceil((entry.reset_at - at) / 1000))));
    next(new AppError('RATE_LIMITED', 'Too many requests; try again shortly'));
    return;
  }

  entry.count += 1;
  next();
};

/**
 * Public, unauthenticated operational reads. The sign-in page needs the maintenance banner, tenant branding and its
 * bulletin board even when no session exists; these return only the message/window, the public profile and notices that
 * target everyone, never users, authors or audience rules.
 */
export function publicSystemRouter(deps: {
  maintenance: MaintenanceService;
  tenant: AdminTenantService;
  bulletins: BulletinService;
}): Router {
  const router = Router();

  router.get('/maintenance', async (_req, res) => {
    res.json({ data: await deps.maintenance.forPublic() });
  });

  router.get('/tenant', async (req, res) => {
    const raw = req.query['slug'];
    const slug = typeof raw === 'string' && raw.trim().length > 0 ? raw.trim() : undefined;
    res.json({ data: await deps.tenant.publicProfile(slug) });
  });

  router.get('/bulletins', limitPublicBulletins, async (req, res) => {
    const raw = req.query['tenant'];
    const slug = typeof raw === 'string' && raw.trim().length > 0 ? raw.trim() : undefined;
    res.setHeader('Cache-Control', 'public, max-age=60, stale-while-revalidate=120');
    res.json({ data: await deps.bulletins.publicFeed(slug) });
  });

  return router;
}
