import { CasefileListQuerySchema } from '@aasb/contracts';
import { Router } from 'express';

import { AppError } from '../http/errors.js';

import type { CasefileStore } from './store.js';

function parseCasefileId(raw: unknown): bigint {
  const value = Number(raw);
  if (!Number.isSafeInteger(value) || value <= 0) {
    throw new AppError('INVALID_REQUEST', 'Casefile ids are positive integers');
  }
  return BigInt(value);
}

/**
 * GET /casefiles and GET /casefiles/:id — read-only. The store applies tenant and row scope; the route only validates
 * shape and turns "not visible" into 404, so a file outside the caller's scope is indistinguishable from a missing one.
 */
export function casefileRouter(store: CasefileStore): Router {
  const router = Router();

  router.get('/', async (req, res) => {
    const auth = req.auth;
    if (!auth) throw AppError.unauthenticated();

    const query = CasefileListQuerySchema.parse(req.query);
    res.json(await store.list(auth, query));
  });

  router.get('/:id', async (req, res) => {
    const auth = req.auth;
    if (!auth) throw AppError.unauthenticated();

    const id = parseCasefileId(req.params.id);
    const data = await store.get(auth, id);
    if (!data) throw AppError.notFound('Casefile not found');

    res.json({ data });
  });

  return router;
}
