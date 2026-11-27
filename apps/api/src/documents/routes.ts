import { createHash } from 'node:crypto';
import { basename } from 'node:path';

import { DocumentSectionCodeSchema } from '@aasb/contracts';
import { Router } from 'express';
import multer from 'multer';

import { AppError } from '../http/errors.js';

import type { AuthContext } from '../auth/context.js';
import type { DocumentStorage } from '../storage/storage.js';
import type { DocumentStore } from './store.js';
import type { DocumentSectionCode } from '@aasb/contracts';
import type { NextFunction, Request, Response } from 'express';

const MAX_UPLOAD_BYTES = 25 * 1024 * 1024;
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: MAX_UPLOAD_BYTES, files: 1 } });

const MANAGEMENT_UPLOAD_ROLES = new Set(['admin', 'super_admin', 'manager', 'branchmanager', 'branchclerk', 'clerk']);
const UPLOAD_ROLES: Record<DocumentSectionCode, ReadonlySet<string>> = {
  INITIAL: MANAGEMENT_UPLOAD_ROLES,
  ADJUSTER: new Set([...MANAGEMENT_UPLOAD_ROLES, 'adjuster']),
  EDITED: new Set([...MANAGEMENT_UPLOAD_ROLES, 'editor']),
  FINAL: MANAGEMENT_UPLOAD_ROLES,
};

const ALLOWED_EXTENSIONS = new Set([
  'pdf',
  'doc',
  'docm',
  'docx',
  'dot',
  'xls',
  'xlsx',
  'jpg',
  'jpeg',
  'jfif',
  'png',
  'bmp',
  'tif',
  'tiff',
  'gif',
  'rtf',
  'zip',
]);

function uploadError(error: unknown, _req: Request, _res: Response, next: NextFunction): void {
  if (error instanceof multer.MulterError && error.code === 'LIMIT_FILE_SIZE') {
    next(new AppError('INVALID_REQUEST', 'The file must be 25 MB or smaller.'));
    return;
  }
  next(error instanceof Error ? new AppError('INVALID_REQUEST', error.message) : error);
}

function canUpload(auth: AuthContext, section: DocumentSectionCode): boolean {
  if (!auth.permissions.includes('document.upload')) return false;
  return auth.roles.some((role) => UPLOAD_ROLES[section].has(role));
}

function isAllowedFile(originalName: string, mimeType: string): boolean {
  const extension = originalName.split('.').pop()?.toLowerCase() ?? '';
  if (!ALLOWED_EXTENSIONS.has(extension)) return false;
  const mime = mimeType.toLowerCase();
  return !mime.startsWith('text/') && !mime.includes('javascript') && mime !== 'image/svg+xml';
}

function cleanName(originalName: string): string {
  const name = basename(originalName.replaceAll('\\', '/'))
    .split('')
    .filter((character) => {
      const code = character.charCodeAt(0);
      return code >= 32 && code !== 127;
    })
    .join('')
    .trim()
    .slice(0, 255);
  return name.length > 0 ? name : 'document';
}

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

  router.post('/casefiles/:id/documents', upload.single('file'), uploadError, async (req: Request, res: Response) => {
    const auth = req.auth;
    if (!auth) throw AppError.unauthenticated();
    if (!auth.permissions.includes('document.upload')) throw AppError.forbidden('Missing permission: document.upload');

    const casefileId = parseId(req.params['id']);
    const section = DocumentSectionCodeSchema.safeParse(req.body?.section_code);
    if (!section.success) {
      throw new AppError('INVALID_REQUEST', 'section_code must be INITIAL, ADJUSTER, EDITED or FINAL');
    }
    if (!canUpload(auth, section.data)) {
      throw AppError.forbidden('Your role cannot upload to this document section.');
    }

    const typeRaw: unknown = req.body?.document_type_id;
    let documentTypeId: number | null = null;
    if (typeRaw !== undefined && typeRaw !== null && typeRaw !== '') {
      const parsed = Number(typeRaw);
      if (!Number.isSafeInteger(parsed) || parsed <= 0) {
        throw new AppError('INVALID_REQUEST', 'document_type_id must be a positive integer');
      }
      documentTypeId = parsed;
    }

    const remarkRaw: unknown = req.body?.remark;
    const remark = typeof remarkRaw === 'string' && remarkRaw.trim().length > 0 ? remarkRaw.trim().slice(0, 255) : null;

    if (!req.file) throw new AppError('INVALID_REQUEST', 'Choose a file to upload.');
    const originalName = cleanName(req.file.originalname);
    if (!isAllowedFile(originalName, req.file.mimetype)) {
      throw new AppError('INVALID_REQUEST', 'That file type is not allowed.');
    }

    // Confirm the casefile is visible before writing bytes, so an unauthorised caller cannot create an orphan file.
    const documents = await store.listForCasefile(auth, casefileId);
    if (documents === null) throw AppError.notFound('Casefile not found');

    const sha256 = createHash('sha256').update(req.file.buffer).digest('hex');
    const storageKey = `${String(casefileId)}/${sha256}`;

    await storage.write(storageKey, req.file.buffer);

    const created = await store.create(auth, casefileId, {
      section_code: section.data,
      document_type_id: documentTypeId,
      original_name: originalName,
      storage_key: storageKey,
      mime_type: req.file.mimetype || null,
      size_bytes: req.file.size,
      sha256,
      remark,
    });
    if (!created) throw AppError.notFound('Casefile not found');

    res.status(201).json({ data: created });
  });

  router.delete('/documents/:id', async (req, res) => {
    const auth = req.auth;
    if (!auth) throw AppError.unauthenticated();
    if (!auth.permissions.includes('document.delete')) throw AppError.forbidden('Missing permission: document.delete');

    const deleted = await store.delete(auth, parseId(req.params['id']));
    if (!deleted) throw AppError.notFound('Document not found');

    // Metadata is soft-deleted; the bytes stay on the volume because V3 rows share storage keys and the audit record
    // should remain reproducible. A future retention job can remove unreferenced files.
    res.status(204).end();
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

  /**
   * Detail-Search final reports: any signed-in user may download a FINAL report from any file in the tenant. The
   * regular download above keeps `document.read` and the casefile scope.
   */
  router.get('/documents/:id/final-report-download', async (req, res) => {
    const auth = req.auth;
    if (!auth) throw AppError.unauthenticated();

    const document = await store.getFinalReportForDownload(auth, parseId(req.params['id']));
    if (!document) throw AppError.notFound('Final report not found');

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
