import { Router } from 'express';

import { AppError } from '../http/errors.js';

import type { AuthContext } from '../auth/context.js';
import type { BulletinService } from './service.js';
import type { Request } from 'express';

function requireAuth(req: Request): AuthContext {
  if (!req.auth) throw AppError.unauthenticated();
  return req.auth;
}

/** `GET /api/v1/bulletins` — active, in-window notices targeted at the signed-in user. */
export function bulletinRouter(service: BulletinService): Router {
  const router = Router();

  router.get('/', async (req, res) => {
    const auth = requireAuth(req);
    res.json({ data: await service.workspaceFeed(auth) });
  });

  return router;
}
