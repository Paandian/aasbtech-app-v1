import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { AccelDocumentStorage, LocalDocumentStorage } from './storage.js';

describe('AccelDocumentStorage', () => {
  it('encodes each path segment and keeps the separators', async () => {
    const storage = new AccelDocumentStorage('/internal-docs/');
    const read = await storage.read('12345/002/adjuster report.pdf');
    expect(read).toEqual({
      kind: 'redirect',
      header: '/internal-docs/12345/002/adjuster%20report.pdf',
    });
  });

  it('refuses a key that tries to escape', async () => {
    const storage = new AccelDocumentStorage('/internal-docs');
    expect(await storage.read('../etc/passwd')).toBeNull();
    expect(await storage.read('/etc/passwd')).toBeNull();
  });
});

describe('LocalDocumentStorage', () => {
  let root: string;

  beforeAll(async () => {
    root = await mkdtemp(join(tmpdir(), 'aasb-docs-'));
    await writeFile(join(root, 'report.pdf'), 'abc');
  });

  afterAll(async () => {
    await rm(root, { recursive: true, force: true });
  });

  it('streams an existing file with its size', async () => {
    const storage = new LocalDocumentStorage(root);
    const read = await storage.read('report.pdf');
    expect(read?.kind).toBe('stream');
    if (read?.kind === 'stream') {
      const chunks: Buffer[] = [];
      for await (const chunk of read.stream) chunks.push(Buffer.from(chunk));
      expect(Buffer.concat(chunks).toString('utf8')).toBe('abc');
      expect(read.size).toBe(3);
    }
  });

  it('returns null for a missing file, so the route can answer DOCUMENT_FILE_MISSING', async () => {
    const storage = new LocalDocumentStorage(root);
    expect(await storage.read('nope.pdf')).toBeNull();
  });

  it('rejects traversal and absolute keys', async () => {
    const storage = new LocalDocumentStorage(root);
    expect(await storage.read('../secret.txt')).toBeNull();
    expect(await storage.read('/etc/passwd')).toBeNull();
    expect(await storage.read('a/../../secret.txt')).toBeNull();
  });
});
