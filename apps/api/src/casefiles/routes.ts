import { CasefileListQuerySchema, CasefilePatchSchema, TransitionRequestSchema } from '@aasb/contracts';
import { Router } from 'express';

import { AppError } from '../http/errors.js';

import type { CasefileStore } from './store.js';
import type { TransitionService } from './transitions.js';
import type { CasefileUpdateService } from './update.js';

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
export function casefileRouter(
  store: CasefileStore,
  transitions: TransitionService,
  updates: CasefileUpdateService,
): Router {
  const router = Router();

  router.get('/', async (req, res) => {
    const auth = req.auth;
    if (!auth) throw AppError.unauthenticated();

    const query = CasefileListQuerySchema.parse(req.query);
    res.json(await store.list(auth, query));
  });

  /** The actions this caller may take from the file's current position. Drives the buttons on the detail screen. */
  router.get('/:id/transitions', async (req, res) => {
    const auth = req.auth;
    if (!auth) throw AppError.unauthenticated();

    const id = parseCasefileId(req.params.id);
    res.json({ data: await transitions.available(auth, id) });
  });

  router.post('/:id/transitions', async (req, res) => {
    const auth = req.auth;
    if (!auth) throw AppError.unauthenticated();

    const id = parseCasefileId(req.params.id);
    const idempotencyKey = req.header('idempotency-key');
    if (!idempotencyKey || idempotencyKey.length < 8) {
      throw new AppError('INVALID_REQUEST', 'An Idempotency-Key header of at least 8 characters is required.');
    }

    const request = TransitionRequestSchema.parse(req.body);
    res.status(200).json(await transitions.apply(auth, id, request, idempotencyKey));
  });

  /** Fields only. The workflow position changes exclusively through `/transitions`. */
  router.patch('/:id', async (req, res) => {
    const auth = req.auth;
    if (!auth) throw AppError.unauthenticated();

    const id = parseCasefileId(req.params.id);
    const patch = CasefilePatchSchema.parse(req.body);
    res.json({ data: await updates.update(auth, id, patch, req.requestId) });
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
