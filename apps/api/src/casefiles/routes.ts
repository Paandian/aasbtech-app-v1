import {
  CasefileActivityQuerySchema,
  CasefileBulkAcceptSchema,
  CasefileCommentCreateSchema,
  CasefileCreateSchema,
  CasefileFraudStatusUpdateSchema,
  CasefileListingQuerySchema,
  CasefileListQuerySchema,
  CasefileNricRevealSchema,
  CasefilePatchSchema,
  CasefileTransferSchema,
  TransitionRequestSchema,
} from '@aasb/contracts';
import { Router } from 'express';

import { requirePermission } from '../auth/require-permission.js';
import { AppError } from '../http/errors.js';

import type { AcknowledgementService } from './acknowledgement.js';
import type { CasefileActivityService } from './activity.js';
import type { CasefileBulkService } from './bulk.js';
import type { CasefileCommentService } from './comments.js';
import type { CasefileCreateService } from './create.js';
import type { CasefileFraudService } from './fraud.js';
import type { CasefileNricService } from './nric.js';
import type { CasefileStore } from './store.js';
import type { CasefileTransferService } from './transfers.js';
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
  comments: CasefileCommentService,
  activity: CasefileActivityService,
  creation: CasefileCreateService,
  transfers: CasefileTransferService,
  nric: CasefileNricService,
  acknowledgement: AcknowledgementService,
  fraud: CasefileFraudService,
  bulk: CasefileBulkService,
): Router {
  const router = Router();

  router.get('/', async (req, res) => {
    const auth = req.auth;
    if (!auth) throw AppError.unauthenticated();

    const query = CasefileListQuerySchema.parse(req.query);
    res.json(await store.list(auth, query));
  });

  /** One aggregate call for the four Home queue cards. */
  router.get('/stats', async (req, res) => {
    const auth = req.auth;
    if (!auth) throw AppError.unauthenticated();

    res.json({ data: await store.stats(auth) });
  });

  /**
   * Detail-Search is a deliberate tenant-wide read: every signed-in user can find any file in the firm. It never
   * crosses the tenant, and the regular list/detail routes keep the caller's row scope.
   */
  router.get('/search', async (req, res) => {
    const auth = req.auth;
    if (!auth) throw AppError.unauthenticated();

    const query = CasefileListQuerySchema.parse(req.query);
    res.json(await store.search(auth, query));
  });

  router.get('/search/export', async (req, res) => {
    const auth = req.auth;
    if (!auth) throw AppError.unauthenticated();

    const query = CasefileListQuerySchema.parse(req.query);
    const workbook = await store.searchExportXlsx(auth, query);
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="Report_${new Date().toISOString().slice(0, 10)}.xlsx"`);
    res.send(workbook);
  });

  router.get('/search/:id', async (req, res) => {
    const auth = req.auth;
    if (!auth) throw AppError.unauthenticated();

    const detail = await store.searchDetail(auth, parseCasefileId(req.params['id']));
    if (!detail) throw AppError.notFound('Casefile not found');
    res.json({ data: detail });
  });

  /** The same filtered set as the Detail-Search table; V3 exported the full set, so there is no row cap. */
  router.get('/export', async (req, res) => {
    const auth = req.auth;
    if (!auth) throw AppError.unauthenticated();

    const query = CasefileListQuerySchema.parse(req.query);
    const csv = await store.exportCsv(auth, query);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="casefiles-${new Date().toISOString().slice(0, 10)}.csv"`,
    );
    res.send(csv);
  });

  router.post('/', async (req, res) => {
    const auth = req.auth;
    if (!auth) throw AppError.unauthenticated();

    const input = CasefileCreateSchema.parse(req.body);
    res.status(201).json({ data: await creation.create(auth, input, req.requestId) });
  });

  /** The actions this caller may take from the file's current position. Drives the buttons on the detail screen. */
  /** Bounded TAT attention rows for Welcome and the login dialog. */
  router.get('/tat-attention', async (req, res) => {
    const auth = req.auth;
    if (!auth) throw AppError.unauthenticated();

    res.json({ data: await store.tatAttention(auth) });
  });

  /** Group counts for the Listing page; drill-down uses the normal list route with explicit filters. */
  router.get('/listing', async (req, res) => {
    const auth = req.auth;
    if (!auth) throw AppError.unauthenticated();

    const query = CasefileListingQuerySchema.parse(req.query);
    res.json({ data: await store.listing(auth, query.group_by) });
  });

  /** The caller's active assignments, token-derived; no user id is accepted. */
  router.get('/my-tasks', async (req, res) => {
    const auth = req.auth;
    if (!auth) throw AppError.unauthenticated();

    const query = CasefileListQuerySchema.parse(req.query);
    res.json(await store.myTasks(auth, query));
  });

  router.post('/bulk-accept', async (req, res) => {
    const auth = req.auth;
    if (!auth) throw AppError.unauthenticated();

    const input = CasefileBulkAcceptSchema.parse(req.body);
    res.json({ data: await bulk.accept(auth, input, req.requestId) });
  });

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

  /** The per-casefile audit feed. The UI shows a short list and offers a larger admin view. */
  /** Adjuster or clerk transfer; the phase and branch do not change. */
  router.post('/:id/transfers', async (req, res) => {
    const auth = req.auth;
    if (!auth) throw AppError.unauthenticated();

    const id = parseCasefileId(req.params['id']);
    const input = CasefileTransferSchema.parse(req.body);
    res.json({ data: await transfers.transfer(auth, id, input, req.requestId) });
  });

  router.get('/:id/activity', async (req, res) => {
    const auth = req.auth;
    if (!auth) throw AppError.unauthenticated();

    const id = parseCasefileId(req.params.id);
    const query = CasefileActivityQuerySchema.parse(req.query);
    res.json({ data: await activity.list(auth, id, query.limit) });
  });

  router.get('/:id/comments', async (req, res) => {
    const auth = req.auth;
    if (!auth) throw AppError.unauthenticated();

    const id = parseCasefileId(req.params.id);
    res.json({ data: await comments.list(auth, id) });
  });

  router.post('/:id/comments', async (req, res) => {
    const auth = req.auth;
    if (!auth) throw AppError.unauthenticated();

    const id = parseCasefileId(req.params.id);
    const input = CasefileCommentCreateSchema.parse(req.body);
    res.status(201).json({ data: await comments.create(auth, id, input.body, req.requestId) });
  });

  router.delete('/:id/comments/:commentId', async (req, res) => {
    const auth = req.auth;
    if (!auth) throw AppError.unauthenticated();

    const id = parseCasefileId(req.params.id);
    const commentId = parseCasefileId(req.params.commentId);
    await comments.remove(auth, id, commentId, req.requestId);
    res.status(204).end();
  });

  /** Decrypts one sealed NRIC field and records who looked at what. Never cached. */
  router.post('/:id/nric/reveal', requirePermission('casefile.nric.read'), async (req, res) => {
    const auth = req.auth;
    if (!auth) throw AppError.unauthenticated();

    const id = parseCasefileId(req.params['id']);
    const { field } = CasefileNricRevealSchema.parse(req.body);
    res.setHeader('Cache-Control', 'no-store');
    res.json({ data: await nric.reveal(auth, id, field, req.requestId) });
  });

  /** The V3 acknowledgement letter, rendered server-side so the browser never assembles the contract document. */
  router.get('/:id/acknowledgement.pdf', async (req, res) => {
    const auth = req.auth;
    if (!auth) throw AppError.unauthenticated();

    const file = await acknowledgement.build(auth, parseCasefileId(req.params['id']));
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', file.disposition);
    res.setHeader('Cache-Control', 'no-store');
    res.send(file.buffer);
  });

  /** Fields only. The workflow position changes exclusively through `/transitions`. */
  router.patch('/:id/fraud-status', requirePermission('casefile.fraud.flag'), async (req, res) => {
    const auth = req.auth;
    if (!auth) throw AppError.unauthenticated();

    const id = parseCasefileId(req.params['id']);
    const input = CasefileFraudStatusUpdateSchema.parse(req.body);
    res.json({ data: await fraud.change(auth, id, input, req.requestId) });
  });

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
