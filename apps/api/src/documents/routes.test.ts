import { Readable } from 'node:stream';

import express, { type Express } from 'express';
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';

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
  permissions: ['casefile.read.all', 'document.read', 'document.upload', 'document.delete'],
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
  remark: null,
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
    getFinalReportForDownload: async () => ({
      storage_key: '12345/004/final report.pdf',
      original_name: 'final report.pdf',
      mime_type: 'application/pdf',
    }),
    create: async () => documentRow,
    delete: async () => ({ casefile_id: 12345, storage_key: '12345/abc.pdf' }),
    ...overrides,
  };
}

function storage(read: DocumentStorage['read']): DocumentStorage {
  return { read, write: async () => undefined, delete: async () => undefined, describe: () => 'test' };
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

describe('POST /casefiles/:id/documents', () => {
  it('writes the bytes, hashes them and creates the metadata row', async () => {
    const write = vi.fn(async () => undefined);
    const create = vi.fn(async () => documentRow);
    const files: DocumentStorage = {
      read: streamOf('x'),
      write,
      delete: async () => undefined,
      describe: () => 'test',
    };

    const response = await request(appWith(store({ create }), files))
      .post('/casefiles/12345/documents')
      .field('section_code', 'INITIAL')
      .field('document_type_id', '3')
      .field('remark', '  Initial report from the adjuster  ')
      .attach('file', Buffer.from('abc'), { filename: 'report.pdf', contentType: 'application/pdf' });

    expect(response.status).toBe(201);
    expect(create).toHaveBeenCalledWith(
      auth,
      12345n,
      expect.objectContaining({
        section_code: 'INITIAL',
        document_type_id: 3,
        original_name: 'report.pdf',
        size_bytes: 3,
        sha256: expect.stringMatching(/^[0-9a-f]{64}$/),
        remark: 'Initial report from the adjuster',
        storage_key: expect.stringMatching(/^12345\/[0-9a-f]{64}$/),
      }),
    );
    expect(write).toHaveBeenCalledWith(expect.stringMatching(/^12345\/[0-9a-f]{64}$/), Buffer.from('abc'));
  });

  it('does not let an adjuster upload an initial document', async () => {
    const adjuster: AuthContext = {
      ...auth,
      roles: ['adjuster'],
      permissions: ['casefile.read.assigned', 'document.upload'],
    };
    const response = await request(appWith(store(), storage(streamOf('x')), adjuster))
      .post('/casefiles/12345/documents')
      .field('section_code', 'INITIAL')
      .attach('file', Buffer.from('abc'), { filename: 'report.pdf', contentType: 'application/pdf' });

    expect(response.status).toBe(403);
  });

  it('rejects a file extension that is not allowed', async () => {
    const response = await request(appWith(store(), storage(streamOf('x'))))
      .post('/casefiles/12345/documents')
      .field('section_code', 'INITIAL')
      .attach('file', Buffer.from('<script>'), { filename: 'payload.html', contentType: 'text/html' });

    expect(response.status).toBe(400);
  });
});

describe('DELETE /documents/:id', () => {
  it('soft-deletes a document', async () => {
    const response = await request(appWith(store(), storage(streamOf('x')))).delete('/documents/900');
    expect(response.status).toBe(204);
  });

  it('requires document.delete', async () => {
    const noDelete: AuthContext = { ...auth, permissions: ['casefile.read.all', 'document.read'] };
    const response = await request(appWith(store(), storage(streamOf('x')), noDelete)).delete('/documents/900');
    expect(response.status).toBe(403);
  });
});

describe('GET /documents/:id/final-report-download', () => {
  it('streams a FINAL report without the document.read permission', async () => {
    const response = await request(appWith(store(), storage(streamOf('pdf-bytes')))).get(
      '/documents/900/final-report-download',
    );
    expect(response.status).toBe(200);
    expect(response.headers['content-disposition']).toContain('final report.pdf');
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
