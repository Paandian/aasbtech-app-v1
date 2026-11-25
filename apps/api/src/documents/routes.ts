import { Router } from 'express';

import { AppError } from '../http/errors.js';

import type { DocumentStorage } from '../storage/storage.js';
import type { DocumentStore } from './store.js';

function parseId(raw: unknown): bigint {
  const value = Number(raw);
  if (!Number.isSafeInteger(value) || value <= 0) {
    throw new AppError('INVALID_REQUEST', 'Ids are positive integers');
  }
  return BigInt(value);
}

/** RFC 6266: ASCII fallback plus the UTF-8 form, so a Malay or Chinese filename survives. */
function disposition(filename: string): string {
  const ascii = filename.replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '_');
  return `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(filename)}`;
}

/**
 * GET /casefiles/:id/documents — metadata only, scoped through the casefile.
 * GET /documents/:id/download — authorises, then either streams (local) or hands off to Nginx (accel).
 */
export function documentRouter(store: DocumentStore, storage: DocumentStorage): Router {
  const router = Router();

  router.get('/casefiles/:id/documents', async (req, res) => {
    const auth = req.auth;
    if (!auth) throw AppError.unauthenticated();
    if (!auth.permissions.includes('document.read')) throw AppError.forbidden('Missing permission: document.read');

    const documents = await store.listForCasefile(auth, parseId(req.params['id']));
    if (!documents) throw AppError.notFound('Casefile not found');

    res.json({ data: documents });
  });

  router.get('/documents/:id/download', async (req, res) => {
    const auth = req.auth;
    if (!auth) throw AppError.unauthenticated();
    if (!auth.permissions.includes('document.read')) throw AppError.forbidden('Missing permission: document.read');

    const document = await store.getForDownload(auth, parseId(req.params['id']));
    if (!document) throw AppError.notFound('Document not found');

    const read = await storage.read(document.storage_key);
    if (!read) {
      throw new AppError(
        'DOCUMENT_FILE_MISSING',
        'The file for this document is not on this server. The metadata is retained; the bytes are not available.',
      );
    }

    res.setHeader('content-type', document.mime_type ?? 'application/octet-stream');
    res.setHeader('content-disposition', disposition(document.original_name));
    res.setHeader('cache-control', 'private, no-store');

    if (read.kind === 'redirect') {
      res.setHeader('x-accel-redirect', read.header);
      res.status(200).end();
      return;
    }

    if (read.size !== null) res.setHeader('content-length', String(read.size));
    read.stream.pipe(res);
  });

  return router;
}
