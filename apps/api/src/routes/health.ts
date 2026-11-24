import { Router } from 'express';

import type { PrismaClient } from '../generated/prisma/client.js';

/**
 * Liveness and readiness. `/healthz` never touches the database, so a DNS blip cannot restart a healthy process;
 * `/readyz` does, so the load balancer and PM2 know when the process cannot serve (srs/to-be/01 "Health").
 */
export function healthRouter(prisma: PrismaClient): Router {
  const router = Router();

  router.get('/healthz', (_req, res) => {
    res.json({ status: 'ok', uptime_s: Math.round(process.uptime()) });
  });

  router.get('/readyz', async (_req, res) => {
    try {
      await prisma.$queryRaw`SELECT 1`;
      res.json({ status: 'ready', checks: { db: 'ok' } });
    } catch {
      res.status(503).json({ status: 'not_ready', checks: { db: 'error' } });
    }
  });

  return router;
}
