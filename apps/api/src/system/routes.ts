import { Router } from 'express';

import type { AdminTenantService } from '../admin/tenant.js';
import type { MaintenanceService } from './maintenance.js';

/**
 * Public, unauthenticated operational reads. The sign-in page needs the maintenance banner and the tenant branding even
 * when no session exists; these return only the message/window and the tenant's public profile, never users or settings.
 */
export function publicSystemRouter(deps: { maintenance: MaintenanceService; tenant: AdminTenantService }): Router {
  const router = Router();

  router.get('/maintenance', async (_req, res) => {
    res.json({ data: await deps.maintenance.forPublic() });
  });

  router.get('/tenant', async (req, res) => {
    const raw = req.query['slug'];
    const slug = typeof raw === 'string' && raw.trim().length > 0 ? raw.trim() : undefined;
    res.json({ data: await deps.tenant.publicProfile(slug) });
  });

  return router;
}
