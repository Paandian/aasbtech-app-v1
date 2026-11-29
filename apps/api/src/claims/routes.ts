import { createHash } from 'node:crypto';

import {
  CancelReceiptRequestSchema,
  ClaimBookkeepingQuerySchema,
  ClaimAdjusterQuerySchema,
  ClaimCreateSchema,
  ClaimHoldReleaseSchema,
  ClaimHoldRequestSchema,
  ClaimLineTransferRequestSchema,
  ClaimHistoryPurgeSchema,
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
import multer from 'multer';

import { requirePermission } from '../auth/require-permission.js';
import { cleanName, fileDisposition, isAllowedFile, MAX_UPLOAD_BYTES } from '../documents/file.js';
import { AppError } from '../http/errors.js';

import { bookkeepingCsv, bookkeepingFileName, buildBookkeepingReport } from './bookkeeping-report.js';
import { buildClaimReport, claimReportFileName } from './report.js';
import { hasClaimOverride } from './scope.js';

import type { DocumentStorage } from '../storage/storage.js';
import type { ClaimCommandService } from './commands.js';
import type { ClaimStore } from './store.js';
import type { NextFunction, Request, Response } from 'express';

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: MAX_UPLOAD_BYTES, files: 1 } });

const PROOF_PERMISSIONS = [
  'claim.pay',
  'claim.review.payroll_manager',
  'claim.review.payroll_clerk',
  'claim.review.manager',
] as const;
const EDITABLE_ATTACHMENT_STATUSES = new Set(['PRE-DRAFT', 'DRAFT']);

function uploadError(error: unknown, _req: Request, _res: Response, next: NextFunction): void {
  if (error instanceof multer.MulterError && error.code === 'LIMIT_FILE_SIZE') {
    next(new AppError('INVALID_REQUEST', 'The file must be 25 MB or smaller.'));
    return;
  }
  next(error instanceof Error ? new AppError('INVALID_REQUEST', error.message) : error);
}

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
export function claimRouter(store: ClaimStore, commands: ClaimCommandService, storage: DocumentStorage): Router {
  const router = Router();

  router.get('/', async (req, res) => {
    const auth = req.auth;
    if (!auth) throw AppError.unauthenticated();

    const query = ClaimListQuerySchema.parse(req.query);
    res.json(await store.list(auth, query));
  });

  router.post('/', requirePermission('claim.admin.override'), async (req, res) => {
    const auth = req.auth;
    if (!auth) throw AppError.unauthenticated();

    const input = ClaimCreateSchema.parse(req.body);
    res.status(201).json({ data: await commands.create(auth, input, req.requestId) });
  });

  router.get('/bookkeeping', async (req, res) => {
    const auth = req.auth;
    if (!auth) throw AppError.unauthenticated();

    const query = ClaimBookkeepingQuerySchema.parse(req.query);
    const register = await store.bookkeeping(auth, query);
    res.json(register);
  });

  router.get('/bookkeeping.csv', async (req, res) => {
    const auth = req.auth;
    if (!auth) throw AppError.unauthenticated();

    const query = ClaimBookkeepingQuerySchema.parse(req.query);
    const register = await store.bookkeeping(auth, query, true);
    res.setHeader('content-type', 'text/csv; charset=utf-8');
    res.setHeader('content-disposition', fileDisposition(bookkeepingFileName(query.month_from, query.month_to, 'csv')));
    res.setHeader('cache-control', 'private, no-store');
    res.end(bookkeepingCsv(register.data, register.totals));
  });

  router.get('/bookkeeping.pdf', async (req, res) => {
    const auth = req.auth;
    if (!auth) throw AppError.unauthenticated();

    const query = ClaimBookkeepingQuerySchema.parse(req.query);
    const register = await store.bookkeeping(auth, query, true);
    const filters = [
      `View: ${query.view === 'all' ? 'All' : query.view === 'paid' ? 'Paid' : 'Outstanding'}`,
      query.month_from === undefined && query.month_to === undefined
        ? 'Invoice month: All'
        : `Invoice month: ${query.month_from ?? 'start'} to ${query.month_to ?? 'end'}`,
      ...(query.search === undefined ? [] : [`Search: ${query.search}`]),
    ].join('    ');
    const pdf = await buildBookkeepingReport({
      tenantName: await store.tenantName(auth),
      rows: register.data,
      totals: register.totals,
      filterLine: filters,
    });
    res.setHeader('content-type', 'application/pdf');
    res.setHeader('content-disposition', fileDisposition(bookkeepingFileName(query.month_from, query.month_to, 'pdf')));
    res.setHeader('cache-control', 'private, no-store');
    res.setHeader('content-length', String(pdf.byteLength));
    res.end(pdf);
  });

  router.get('/adjusters', async (req, res) => {
    const auth = req.auth;
    if (!auth) throw AppError.unauthenticated();

    const query = ClaimAdjusterQuerySchema.parse(req.query);
    res.json({
      data: await store.adjusters(auth, query.branch_id === undefined ? undefined : BigInt(query.branch_id)),
    });
  });

  /** Section B lookup by casefile id. It returns report fields only, never insured/NRIC data. */
  router.get('/casefile/:id', async (req, res) => {
    const auth = req.auth;
    if (!auth) throw AppError.unauthenticated();

    const lookup = await store.lookupCasefile(auth, parseId(req.params['id']));
    if (!lookup) throw AppError.notFound('Casefile not found');
    res.json({ data: lookup });
  });

  /** Super-admin retention action: permanently removes groups before the cutoff (typed confirmation required). */
  router.post('/history/purge', requirePermission('claim.admin.override'), async (req, res) => {
    const auth = req.auth;
    if (!auth) throw AppError.unauthenticated();

    const input = ClaimHistoryPurgeSchema.parse(req.body);
    res.json({ data: await commands.purgeHistory(auth, input) });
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

  router.get('/:id/attachments/:attachmentId/download', async (req, res) => {
    const auth = req.auth;
    if (!auth) throw AppError.unauthenticated();

    const file = await store.attachmentForDownload(
      auth,
      parseId(req.params['id']),
      parseId(req.params['attachmentId']),
    );
    if (!file) throw AppError.notFound('Claim attachment not found');

    const read = await storage.read(file.storage_key);
    if (!read) {
      throw new AppError(
        'DOCUMENT_FILE_MISSING',
        'The file for this attachment is not on this server. The metadata is retained; the bytes are not available.',
      );
    }

    res.setHeader('content-type', file.mime_type ?? 'application/octet-stream');
    res.setHeader('content-disposition', fileDisposition(file.original_name));
    res.setHeader('cache-control', 'private, no-store');

    if (read.kind === 'redirect') {
      res.setHeader('x-accel-redirect', read.header);
      res.status(200).end();
      return;
    }

    if (read.size !== null) res.setHeader('content-length', String(read.size));
    read.stream.pipe(res);
  });

  router.delete('/:id/attachments/:attachmentId', async (req, res) => {
    const auth = req.auth;
    if (!auth) throw AppError.unauthenticated();

    await commands.deleteAttachment(
      auth,
      parseId(req.params['id']),
      parseId(req.params['attachmentId']),
      req.requestId,
    );
    res.status(204).end();
  });

  router.post('/:id/attachments', upload.single('file'), uploadError, async (req: Request, res: Response) => {
    const auth = req.auth;
    if (!auth) throw AppError.unauthenticated();
    if (!auth.permissions.includes('document.upload')) {
      throw AppError.forbidden('Missing permission: document.upload');
    }

    const groupId = parseId(req.params['id']);
    const context = await store.attachmentContext(auth, groupId);
    if (!context) throw AppError.notFound('Monthly claim group not found');

    const kind = req.body?.kind === 'PAYMENT_PROOF' ? 'PAYMENT_PROOF' : 'CLAIM_DOC';
    if (kind === 'PAYMENT_PROOF') {
      if (!(hasClaimOverride(auth) || PROOF_PERMISSIONS.some((permission) => auth.permissions.includes(permission)))) {
        throw AppError.forbidden('Only management or payroll can add payment proof.');
      }
    } else {
      if (context.adjuster_id !== auth.user_id && !hasClaimOverride(auth)) {
        throw AppError.forbidden('Only the owning adjuster can add claim documents.');
      }
      if (!EDITABLE_ATTACHMENT_STATUSES.has(context.status) && !hasClaimOverride(auth)) {
        throw AppError.businessRule('Claim documents can only be added while the claim is a draft.');
      }
    }

    const categoryRaw: unknown = req.body?.category;
    const category =
      typeof categoryRaw === 'string' && categoryRaw.trim().length > 0 ? categoryRaw.trim().slice(0, 40) : null;

    let lineId: number | null = null;
    const lineRaw: unknown = req.body?.line_id;
    if (lineRaw !== undefined && lineRaw !== null && lineRaw !== '') {
      const parsed = Number(lineRaw);
      if (!Number.isSafeInteger(parsed) || parsed <= 0) {
        throw new AppError('INVALID_REQUEST', 'line_id must be a positive integer');
      }
      lineId = parsed;
    }

    if (!req.file) throw new AppError('INVALID_REQUEST', 'Choose a file to upload.');
    const originalName = cleanName(req.file.originalname);
    if (!isAllowedFile(originalName, req.file.mimetype)) {
      throw new AppError('INVALID_REQUEST', 'That file type is not allowed.');
    }

    const sha256 = createHash('sha256').update(req.file.buffer).digest('hex');
    const storageKey = `claims/${String(groupId)}/${sha256}`;
    await storage.write(storageKey, req.file.buffer);

    const created = await commands.addAttachment(
      auth,
      groupId,
      {
        kind,
        category,
        line_id: lineId,
        storage_key: storageKey,
        original_name: originalName,
        mime_type: req.file.mimetype || null,
        size_bytes: req.file.size,
        sha256,
      },
      req.requestId,
    );
    res.status(201).json({ data: created });
  });

  router.get('/:id/report.pdf', async (req, res) => {
    const auth = req.auth;
    if (!auth) throw AppError.unauthenticated();

    const detail = await store.get(auth, parseId(req.params['id']));
    if (!detail) throw AppError.notFound('Monthly claim group not found');
    if (detail.status === 'TRANSFERRED') {
      throw AppError.businessRule('A transferred PENDING claim has no report.');
    }

    const tenantName = await store.tenantName(auth);
    const pdf = await buildClaimReport({ tenantName, detail });

    res.setHeader('content-type', 'application/pdf');
    res.setHeader('content-disposition', fileDisposition(claimReportFileName(detail.month, detail.adjuster_name)));
    res.setHeader('cache-control', 'private, no-store');
    res.setHeader('content-length', String(pdf.byteLength));
    res.end(pdf);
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
