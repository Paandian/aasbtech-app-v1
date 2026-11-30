import { Router } from 'express';

import { requirePermission } from '../auth/require-permission.js';
import { AppError } from '../http/errors.js';

import type { DirectorDashboardService } from './director.js';

/** Read-only, tenant-wide Director scorecard. */
export function dashboardRouter(service: DirectorDashboardService): Router {
  const router = Router();

  router.get('/director', requirePermission('dashboard.director.view'), async (req, res) => {
    const auth = req.auth;
    if (!auth) throw AppError.unauthenticated();

    res.json({ data: await service.get(auth) });
  });

  return router;
}
