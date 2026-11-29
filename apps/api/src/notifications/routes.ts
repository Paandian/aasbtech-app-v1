import { NotificationDeleteSchema, NotificationQuerySchema } from '@aasb/contracts';
import { Router } from 'express';

import { AppError } from '../http/errors.js';

import type { NotificationService } from './service.js';

function parseId(raw: unknown): bigint {
  const value = Number(raw);
  if (!Number.isSafeInteger(value) || value <= 0) {
    throw new AppError('INVALID_REQUEST', 'Notification ids are positive integers');
  }
  return BigInt(value);
}

/** The signed-in user's bell. There is no cross-user read and no permission beyond a valid session. */
export function notificationRouter(service: NotificationService): Router {
  const router = Router();

  router.get('/', async (req, res) => {
    const auth = req.auth;
    if (!auth) throw AppError.unauthenticated();

    const query = NotificationQuerySchema.parse(req.query);
    res.json(await service.list(auth, query.limit));
  });

  router.post('/read-all', async (req, res) => {
    const auth = req.auth;
    if (!auth) throw AppError.unauthenticated();

    res.json({ data: { updated: await service.markAllRead(auth) } });
  });

  router.post('/delete', async (req, res) => {
    const auth = req.auth;
    if (!auth) throw AppError.unauthenticated();

    const input = NotificationDeleteSchema.parse(req.body);
    res.json({ data: { deleted: await service.deleteMany(auth, input.ids.map(BigInt)) } });
  });

  router.delete('/:id', async (req, res) => {
    const auth = req.auth;
    if (!auth) throw AppError.unauthenticated();

    await service.delete(auth, parseId(req.params['id']));
    res.status(204).end();
  });

  router.post('/:id/read', async (req, res) => {
    const auth = req.auth;
    if (!auth) throw AppError.unauthenticated();

    await service.markRead(auth, parseId(req.params['id']));
    res.status(204).end();
  });

  return router;
}
