import {
  CancelReceiptRequestSchema,
  ClaimCreateSchema,
  ClaimHoldReleaseSchema,
  ClaimHoldRequestSchema,
  ClaimLineTransferRequestSchema,
  ClaimListQuerySchema,
  ClaimMessageCreateSchema,
  ClaimNoteCreateSchema,
  ClaimSectionAUpdateSchema,
  ClaimSectionBFullUpdateSchema,
  ClaimSectionBUpdateSchema,
  ClaimSectionCFullUpdateSchema,
  ClaimSectionCUpdateSchema,
  ClaimTransitionRequestSchema,
  RecordReceiptRequestSchema,
} from '@aasb/contracts';
import { Router } from 'express';

import { requirePermission } from '../auth/require-permission.js';
import { AppError } from '../http/errors.js';

import type { ClaimCommandService } from './commands.js';
import type { ClaimStore } from './store.js';

function parseId(raw: unknown): bigint {
  const value = Number(raw);
  if (!Number.isSafeInteger(value) || value <= 0) {
    throw new AppError('INVALID_REQUEST', 'Claim ids are positive integers');
  }
  return BigInt(value);
}

/**
 * `/claims` — monthly claim groups. Scope is decided by `claim.read.own` / `claim.read.all` in the store; mutations
 * check the transition's own permission in the rules table. No route compares a role name.
 */
export function claimRouter(store: ClaimStore, commands: ClaimCommandService): Router {
  const router = Router();

  router.get('/', async (req, res) => {
    const auth = req.auth;
    if (!auth) throw AppError.unauthenticated();

    const query = ClaimListQuerySchema.parse(req.query);
    res.json(await store.list(auth, query));
  });

  router.post('/', requirePermission('claim.submit'), async (req, res) => {
    const auth = req.auth;
    if (!auth) throw AppError.unauthenticated();

    const input = ClaimCreateSchema.parse(req.body);
    res.status(201).json({ data: await commands.create(auth, input, req.requestId) });
  });

  router.get('/adjusters', async (req, res) => {
    const auth = req.auth;
    if (!auth) throw AppError.unauthenticated();

    res.json({ data: await store.adjusters(auth) });
  });

  /** Section B lookup by casefile id. It returns report fields only, never insured/NRIC data. */
  router.get('/casefile/:id', async (req, res) => {
    const auth = req.auth;
    if (!auth) throw AppError.unauthenticated();

    const lookup = await store.lookupCasefile(auth, parseId(req.params['id']));
    if (!lookup) throw AppError.notFound('Casefile not found');
    res.json({ data: lookup });
  });

  router.get('/:id/transitions', async (req, res) => {
    const auth = req.auth;
    if (!auth) throw AppError.unauthenticated();

    res.json({ data: await store.transitions(auth, parseId(req.params['id'])) });
  });

  /** Admin/system activation of a PRE-DRAFT forecast into the active DRAFT claim. */
  router.post('/:id/activate', requirePermission('claim.admin.override'), async (req, res) => {
    const auth = req.auth;
    if (!auth) throw AppError.unauthenticated();

    res.json({ data: await commands.activate(auth, parseId(req.params['id']), req.requestId) });
  });

  router.put('/:id/section-a', async (req, res) => {
    const auth = req.auth;
    if (!auth) throw AppError.unauthenticated();

    const input = ClaimSectionAUpdateSchema.parse(req.body);
    res.json({ data: await commands.updateSectionA(auth, parseId(req.params['id']), input, req.requestId) });
  });

  router.put('/:id/section-b/full', async (req, res) => {
    const auth = req.auth;
    if (!auth) throw AppError.unauthenticated();

    const input = ClaimSectionBFullUpdateSchema.parse(req.body);
    res.json({ data: await commands.replaceSectionBFull(auth, parseId(req.params['id']), input, req.requestId) });
  });

  router.put('/:id/section-c/full', async (req, res) => {
    const auth = req.auth;
    if (!auth) throw AppError.unauthenticated();

    const input = ClaimSectionCFullUpdateSchema.parse(req.body);
    res.json({ data: await commands.replaceSectionCFull(auth, parseId(req.params['id']), input, req.requestId) });
  });

  router.post('/:id/transitions', async (req, res) => {
    const auth = req.auth;
    if (!auth) throw AppError.unauthenticated();

    const input = ClaimTransitionRequestSchema.parse(req.body);
    res.json({ data: await commands.transition(auth, parseId(req.params['id']), input, req.requestId) });
  });

  router.put('/:id/section-b', async (req, res) => {
    const auth = req.auth;
    if (!auth) throw AppError.unauthenticated();

    const input = ClaimSectionBUpdateSchema.parse(req.body);
    res.json({ data: await commands.replaceSectionB(auth, parseId(req.params['id']), input, req.requestId) });
  });

  router.put('/:id/section-c', async (req, res) => {
    const auth = req.auth;
    if (!auth) throw AppError.unauthenticated();

    const input = ClaimSectionCUpdateSchema.parse(req.body);
    res.json({ data: await commands.replaceSectionC(auth, parseId(req.params['id']), input, req.requestId) });
  });

  router.post('/:id/notes', async (req, res) => {
    const auth = req.auth;
    if (!auth) throw AppError.unauthenticated();

    const input = ClaimNoteCreateSchema.parse(req.body);
    res.status(201).json({ data: await commands.addNote(auth, parseId(req.params['id']), input, req.requestId) });
  });

  router.post('/:id/messages', async (req, res) => {
    const auth = req.auth;
    if (!auth) throw AppError.unauthenticated();

    const input = ClaimMessageCreateSchema.parse(req.body);
    res.status(201).json({ data: await commands.addMessage(auth, parseId(req.params['id']), input, req.requestId) });
  });

  router.post('/:id/transfer-lines', async (req, res) => {
    const auth = req.auth;
    if (!auth) throw AppError.unauthenticated();

    const input = ClaimLineTransferRequestSchema.parse(req.body);
    res.json({ data: await commands.transferLines(auth, parseId(req.params['id']), input, req.requestId) });
  });

  router.post('/:id/hold', async (req, res) => {
    const auth = req.auth;
    if (!auth) throw AppError.unauthenticated();

    const input = ClaimHoldRequestSchema.parse(req.body);
    res.json({ data: await commands.setHold(auth, parseId(req.params['id']), input, req.requestId) });
  });

  router.post('/:id/hold/release', async (req, res) => {
    const auth = req.auth;
    if (!auth) throw AppError.unauthenticated();

    const input = ClaimHoldReleaseSchema.parse(req.body);
    res.json({ data: await commands.releaseHold(auth, parseId(req.params['id']), input, req.requestId) });
  });

  router.post('/:id/receipts', requirePermission('claim.pay'), async (req, res) => {
    const auth = req.auth;
    if (!auth) throw AppError.unauthenticated();

    const input = RecordReceiptRequestSchema.parse(req.body);
    res.status(201).json({ data: await commands.recordReceipt(auth, parseId(req.params['id']), input, req.requestId) });
  });

  router.post('/:id/receipts/:receiptId/cancel', requirePermission('claim.pay'), async (req, res) => {
    const auth = req.auth;
    if (!auth) throw AppError.unauthenticated();

    const input = CancelReceiptRequestSchema.parse(req.body);
    res.json({
      data: await commands.cancelReceipt(
        auth,
        parseId(req.params['id']),
        parseId(req.params['receiptId']),
        input,
        req.requestId,
      ),
    });
  });

  router.get('/:id', async (req, res) => {
    const auth = req.auth;
    if (!auth) throw AppError.unauthenticated();

    const detail = await store.get(auth, parseId(req.params['id']));
    if (!detail) throw AppError.notFound('Monthly claim group not found');
    res.json({ data: detail });
  });

  return router;
}
