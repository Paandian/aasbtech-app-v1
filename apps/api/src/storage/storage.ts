import { createReadStream } from 'node:fs';
import { mkdir, readdir, rm, stat, writeFile } from 'node:fs/promises';
import { dirname, join, resolve, sep } from 'node:path';

import type { Readable } from 'node:stream';

/**
 * Where document bytes come from. This is the seam that keeps tests and CI independent of the 149 GB V3 volume: the
 * application never builds a file path, it asks a provider.
 *
 * - `LocalDocumentStorage` reads from a directory (development, or a small fixture set).
 * - `AccelDocumentStorage` returns an `X-Accel-Redirect` header, so Nginx serves the bytes and Node never proxies them
 *   (production; the V3 pattern, kept).
 */
export type StorageRead =
  { kind: 'stream'; stream: Readable; size: number | null } | { kind: 'redirect'; header: string };

export type StorageEntry = { key: string; size: number; modifiedAt: Date };

export type DocumentStorage = {
  read(storageKey: string): Promise<StorageRead | null>;
  write(storageKey: string, data: Buffer): Promise<void>;
  delete(storageKey: string): Promise<void>;
  /** Optional recursive listing, used by the integration housekeeping job. */
  list?(prefix: string): Promise<StorageEntry[]>;
  describe(): string;
};

/**
 * A storage key is a relative path migrated verbatim from V3. Reject anything that could escape the root.
 */
function isSafeKey(key: string): boolean {
  if (key.length === 0 || key.startsWith('/') || key.startsWith('\\')) return false;
  if (key.includes('\0')) return false;
  return !key.split(/[\\/]/).includes('..');
}

export class LocalDocumentStorage implements DocumentStorage {
  private readonly root: string;

  constructor(root: string) {
    this.root = resolve(root);
  }

  describe(): string {
    return `local:${this.root}`;
  }

  async read(storageKey: string): Promise<StorageRead | null> {
    if (!isSafeKey(storageKey)) return null;

    const full = resolve(this.root, storageKey);
    if (full !== this.root && !full.startsWith(this.root + sep)) return null;

    try {
      const info = await stat(full);
      if (!info.isFile()) return null;
      return { kind: 'stream', stream: createReadStream(full), size: info.size };
    } catch {
      return null;
    }
  }

  async write(storageKey: string, data: Buffer): Promise<void> {
    if (!isSafeKey(storageKey)) throw new Error('unsafe storage key');

    const full = resolve(this.root, storageKey);
    if (full !== this.root && !full.startsWith(this.root + sep)) throw new Error('unsafe storage key');

    await mkdir(dirname(full), { recursive: true });
    await writeFile(full, data);
  }

  async delete(storageKey: string): Promise<void> {
    if (!isSafeKey(storageKey)) throw new Error('unsafe storage key');

    const full = resolve(this.root, storageKey);
    if (full !== this.root && !full.startsWith(this.root + sep)) throw new Error('unsafe storage key');

    await rm(full, { force: true });
  }

  async list(prefix: string): Promise<StorageEntry[]> {
    if (!isSafeKey(prefix)) return [];
    const base = resolve(this.root, prefix);
    if (base !== this.root && !base.startsWith(this.root + sep)) return [];

    const entries: StorageEntry[] = [];
    const walk = async (directory: string): Promise<void> => {
      let children;
      try {
        children = await readdir(directory, { withFileTypes: true });
      } catch {
        return;
      }
      for (const child of children) {
        const full = join(directory, child.name);
        if (child.isDirectory()) {
          await walk(full);
          continue;
        }
        if (!child.isFile()) continue;
        const info = await stat(full);
        entries.push({
          key: full.slice(this.root.length + 1).replaceAll('\\', '/'),
          size: info.size,
          modifiedAt: info.mtime,
        });
      }
    };
    await walk(base);
    return entries;
  }
}

export class AccelDocumentStorage implements DocumentStorage {
  private readonly prefix: string;
  private readonly root: string | null;

  constructor(prefix: string, root: string | null = null) {
    this.prefix = prefix.replace(/\/+$/, '');
    this.root = root === null ? null : resolve(root);
  }

  describe(): string {
    return `accel:${this.prefix}`;
  }

  async read(storageKey: string): Promise<StorageRead | null> {
    if (!isSafeKey(storageKey)) return null;
    // Nginx owns existence; an internal location that is missing returns 404 to the browser.
    return {
      kind: 'redirect',
      header: `${this.prefix}/${storageKey.split(/[\\/]/).map(encodeURIComponent).join('/')}`,
    };
  }

  /** Writes to the shared volume even when Nginx serves the bytes; the API is the only writer. */
  async write(storageKey: string, data: Buffer): Promise<void> {
    if (this.root === null) throw new Error('writable storage root is not configured');
    await new LocalDocumentStorage(this.root).write(storageKey, data);
  }

  async delete(storageKey: string): Promise<void> {
    if (this.root === null) throw new Error('writable storage root is not configured');
    await new LocalDocumentStorage(this.root).delete(storageKey);
  }

  async list(prefix: string): Promise<StorageEntry[]> {
    if (this.root === null) return [];
    return new LocalDocumentStorage(this.root).list(prefix);
  }
}

export function createDocumentStorage(options: { root: string; accelPrefix?: string }): DocumentStorage {
  if (options.accelPrefix) return new AccelDocumentStorage(options.accelPrefix, options.root);
  return new LocalDocumentStorage(options.root);
}

/** Exposed for tests: the directory part of a key, used when reporting an unavailable file. */
export function storageDirectory(storageKey: string): string {
  return dirname(storageKey).replaceAll('\\', '/');
}
