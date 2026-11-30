import { mkdir, readFile, readdir, rename, stat, unlink, writeFile } from 'node:fs/promises';
import { dirname, join, posix, resolve } from 'node:path';

import SftpClient from 'ssh2-sftp-client';

type FileInfo = SftpClient.FileInfo;

export type MerimenSourceDir = 'incoming' | 'temp' | 'processed' | 'error';

export type MerimenFile = { name: string; size: number; modifiedAt: Date };

export type MerimenSource = {
  /** Lists CSV files in a folder; the review queue defaults to `incoming`. */
  list(directory?: MerimenSourceDir): Promise<MerimenFile[]>;
  read(name: string): Promise<Buffer>;
  /** Move a file between the configured directories; returns the final name. */
  move(name: string, from: MerimenSourceDir, to: MerimenSourceDir, targetName: string): Promise<string>;
  remove(name: string, directory: MerimenSourceDir): Promise<void>;
  close(): Promise<void>;
};

export type LocalMerimenSourceOptions = {
  root: string;
  incoming: string;
  temp: string;
  processed: string;
  error: string;
};

export type SftpMerimenSourceOptions = {
  host: string;
  port: number;
  username: string;
  password: string;
  incoming: string;
  temp: string;
  processed: string;
  error: string;
  readyTimeout?: number;
};

function directories(options: LocalMerimenSourceOptions): Record<MerimenSourceDir, string> {
  return {
    incoming: resolve(options.root, options.incoming),
    temp: resolve(options.root, options.temp),
    processed: resolve(options.root, options.processed),
    error: resolve(options.root, options.error),
  };
}

async function ensureDirectories(dirs: Record<MerimenSourceDir, string>): Promise<void> {
  for (const directory of Object.values(dirs)) await mkdir(directory, { recursive: true });
}

async function uniqueLocalName(directory: string, base: string): Promise<string> {
  let name = base;
  let counter = 0;
  for (;;) {
    try {
      await stat(join(directory, name));
      counter += 1;
      name = base.replace(/\.csv$/i, `_${String(counter)}.csv`);
    } catch {
      return name;
    }
  }
}

/** Local folder adapter for development/UAT; the production adapter speaks SFTP to the same layout. */
export function createLocalMerimenSource(options: LocalMerimenSourceOptions): MerimenSource {
  const dirs = directories(options);

  return {
    async list(directory = 'incoming') {
      await ensureDirectories(dirs);
      const entries = await readdir(dirs[directory], { withFileTypes: true });
      const files: MerimenFile[] = [];
      for (const entry of entries) {
        if (!entry.isFile() || !entry.name.toLowerCase().endsWith('.csv')) continue;
        const info = await stat(join(dirs[directory], entry.name));
        files.push({ name: entry.name, size: info.size, modifiedAt: info.mtime });
      }
      return files.sort((left, right) => left.name.localeCompare(right.name));
    },

    async read(name) {
      return readFile(join(dirs.incoming, name));
    },

    async move(name, from, to, targetName) {
      const source = join(dirs[from], name);
      const finalName = await uniqueLocalName(dirs[to], targetName);
      const destination = join(dirs[to], finalName);
      await mkdir(dirname(destination), { recursive: true });
      try {
        await rename(source, destination);
      } catch {
        // A cross-device move on a mounted CSV volume; copy then remove the source.
        const bytes = await readFile(source);
        await writeFile(destination, bytes);
        await unlink(source);
      }
      return finalName;
    },

    async remove(name, directory) {
      await unlink(join(dirs[directory], name));
    },

    async close() {
      // Nothing to close for a local folder.
    },
  };
}

/** SFTP adapter. Modern KEX/host-key negotiation is the default; legacy algorithms are deliberately not enabled. */
export function createSftpMerimenSource(options: SftpMerimenSourceOptions): MerimenSource {
  const client = new SftpClient();
  let connected = false;
  const dirs: Record<MerimenSourceDir, string> = {
    incoming: options.incoming,
    temp: options.temp,
    processed: options.processed,
    error: options.error,
  };

  async function connect(): Promise<void> {
    if (connected) return;
    await client.connect({
      host: options.host,
      port: options.port,
      username: options.username,
      password: options.password,
      readyTimeout: options.readyTimeout ?? 20_000,
    });
    connected = true;
  }

  async function uniqueSftpName(directory: string, base: string): Promise<string> {
    let name = base;
    let counter = 0;
    for (;;) {
      if (!(await client.exists(posix.join(directory, name)))) return name;
      counter += 1;
      name = base.replace(/\.csv$/i, `_${String(counter)}.csv`);
    }
  }

  return {
    async list(directory = 'incoming') {
      await connect();
      const entries = (await client.list(dirs[directory])) as FileInfo[];
      return entries
        .filter((entry) => entry.type !== 'd' && entry.name.toLowerCase().endsWith('.csv'))
        .map((entry) => ({
          name: entry.name,
          size: entry.size,
          modifiedAt: new Date(entry.modifyTime ?? Date.now()),
        }))
        .sort((left, right) => left.name.localeCompare(right.name));
    },

    async read(name) {
      await connect();
      const bytes = await client.get(posix.join(dirs.incoming, name));
      if (!Buffer.isBuffer(bytes)) throw new Error(`SFTP returned no bytes for ${name}`);
      return bytes;
    },

    async move(name, from, to, targetName) {
      await connect();
      const finalName = await uniqueSftpName(dirs[to], targetName);
      await client.rename(posix.join(dirs[from], name), posix.join(dirs[to], finalName));
      return finalName;
    },

    async remove(name, directory) {
      await connect();
      await client.delete(posix.join(dirs[directory], name));
    },

    async close() {
      if (!connected) return;
      connected = false;
      try {
        await client.end();
      } catch {
        // The client can already be closed after a network failure; do not mask the original error.
      }
    },
  };
}
