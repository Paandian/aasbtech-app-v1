import { Router } from 'express';

import type { MaintenanceService } from './maintenance.js';

/**
 * Public, unauthenticated operational reads. The sign-in page needs the maintenance banner even when no session exists;
 * it returns only the message and window, never settings or users.
 */
export function publicSystemRouter(maintenance: MaintenanceService): Router {
  const router = Router();

  router.get('/maintenance', async (_req, res) => {
    res.json({ data: await maintenance.forPublic() });
  });

  return router;
}
