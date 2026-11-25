import { Readable } from 'node:stream';

import express, { type Express } from 'express';
import request from 'supertest';
import { describe, expect, it } from 'vitest';

import { errorHandler } from '../http/error-handler.js';
import { requestId } from '../http/request-id.js';

import { documentRouter } from './routes.js';

import type { AuthContext } from '../auth/context.js';
import type { DocumentStorage } from '../storage/storage.js';
import type { DocumentStore } from './store.js';
import type { Document } from '@aasb/contracts';

const auth: AuthContext = {
  user_id: 5n,
  tenant_id: 1n,
  roles: ['manager'],
  permissions: ['casefile.read.all', 'document.read'],
  branch_ids: [],
};

const documentRow: Document = {
  id: 900,
  casefile_id: 12345,
  section_code: 'ADJUSTER',
  document_type_id: 3,
  document_type_name: 'Adjuster Report',
  original_name: 'adjuster report.pdf',
  mime_type: 'application/pdf',
  size_bytes: 2048,
  sha256: 'a'.repeat(64),
  uploaded_by: 5,
  uploaded_at: '2026-01-02T03:04:05.000Z',
  has_file: true,
};

function store(overrides: Partial<DocumentStore> = {}): DocumentStore {
  return {
    listForCasefile: async () => [documentRow],
    getForDownload: async () => ({
      storage_key: '12345/002/adjuster report.pdf',
      original_name: 'adjuster report.pdf',
      mime_type: 'application/pdf',
    }),
    ...overrides,
  };
}

function storage(read: DocumentStorage['read']): DocumentStorage {
  return { read, describe: () => 'test' };
}

function appWith(deps: DocumentStore, files: DocumentStorage, context: AuthContext | null = auth): Express {
  const app = express();
  app.use(requestId);
  app.use((req, _res, next) => {
    if (context) req.auth = context;
    next();
  });
  app.use(documentRouter(deps, files));
  app.use(errorHandler);
  return app;
}

const streamOf =
  (text: string): DocumentStorage['read'] =>
  async () => ({
    kind: 'stream',
    stream: Readable.from([Buffer.from(text)]),
    size: text.length,
  });

describe('GET /casefiles/:id/documents', () => {
  it('returns metadata with the availability flag', async () => {
    const response = await request(appWith(store(), storage(streamOf('x')))).get('/casefiles/12345/documents');
    expect(response.status).toBe(200);
    expect(response.body.data[0]).toMatchObject({ id: 900, has_file: true, section_code: 'ADJUSTER' });
  });

  it('returns 404 when the casefile is outside the caller scope', async () => {
    const response = await request(appWith(store({ listForCasefile: async () => null }), storage(streamOf('x')))).get(
      '/casefiles/999/documents',
    );
    expect(response.status).toBe(404);
    expect(response.body.error.code).toBe('NOT_FOUND');
  });

  it('requires document.read', async () => {
    const noDocs: AuthContext = { ...auth, permissions: ['casefile.read.all'] };
    const response = await request(appWith(store(), storage(streamOf('x')), noDocs)).get('/casefiles/12345/documents');
    expect(response.status).toBe(403);
    expect(response.body.error.code).toBe('FORBIDDEN');
  });
});

describe('GET /documents/:id/download', () => {
  it('streams the file with a filename header', async () => {
    const response = await request(appWith(store(), storage(streamOf('pdf-bytes')))).get('/documents/900/download');
    expect(response.status).toBe(200);
    expect(response.headers['content-type']).toBe('application/pdf');
    expect(response.headers['content-disposition']).toContain('adjuster report.pdf');
    expect(response.body.toString('utf8')).toBe('pdf-bytes');
  });

  it('returns 410 DOCUMENT_FILE_MISSING when the bytes are absent', async () => {
    const response = await request(
      appWith(
        store(),
        storage(async () => null),
      ),
    ).get('/documents/900/download');
    expect(response.status).toBe(410);
    expect(response.body.error.code).toBe('DOCUMENT_FILE_MISSING');
    expect(response.body.request_id).toEqual(expect.any(String));
  });

  it('hands off to nginx with X-Accel-Redirect when the storage is accel', async () => {
    // The fake provider decides the header; the real AccelDocumentStorage encoding is covered in storage.test.ts.
    const files = storage(async (key) => ({ kind: 'redirect', header: `/internal-docs/${key}` }));
    const response = await request(appWith(store(), files)).get('/documents/900/download');
    expect(response.status).toBe(200);
    expect(response.headers['x-accel-redirect']).toBe('/internal-docs/12345/002/adjuster report.pdf');
  });

  it('returns 404 for a document outside the caller scope', async () => {
    const response = await request(appWith(store({ getForDownload: async () => null }), storage(streamOf('x')))).get(
      '/documents/900/download',
    );
    expect(response.status).toBe(404);
  });
});
