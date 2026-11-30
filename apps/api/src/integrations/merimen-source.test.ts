import { mkdtemp, mkdir, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { createLocalMerimenSource } from './merimen-source.js';

const roots: string[] = [];

async function fixture(): Promise<{ root: string; source: ReturnType<typeof createLocalMerimenSource> }> {
  const root = await mkdtemp(join(tmpdir(), 'merimen-source-'));
  roots.push(root);
  await mkdir(join(root, 'incoming/cases'), { recursive: true });
  await mkdir(join(root, 'temp'), { recursive: true });
  await mkdir(join(root, 'processed/cases'), { recursive: true });
  await mkdir(join(root, 'error/cases'), { recursive: true });
  return {
    root,
    source: createLocalMerimenSource({
      root,
      incoming: 'incoming/cases',
      temp: 'temp',
      processed: 'processed/cases',
      error: 'error/cases',
    }),
  };
}

afterEach(async () => {
  const { rm } = await import('node:fs/promises');
  for (const root of roots.splice(0)) await rm(root, { recursive: true, force: true });
});

describe('local Merimen source', () => {
  it('lists CSV files with their modification time and ignores other files', async () => {
    const { root, source } = await fixture();
    await writeFile(join(root, 'incoming/cases/PROCESSED_20260424_1607.csv'), 'a,b\n1,2\n');
    await writeFile(join(root, 'incoming/cases/notes.txt'), 'ignore me');

    const files = await source.list();

    expect(files).toHaveLength(1);
    expect(files[0]?.name).toBe('PROCESSED_20260424_1607.csv');
    expect(files[0]?.modifiedAt).toBeInstanceOf(Date);
  });

  it('moves through temp and keeps an existing processed name instead of overwriting it', async () => {
    const { root, source } = await fixture();
    await writeFile(join(root, 'incoming/cases/original.csv'), 'row');
    await writeFile(join(root, 'processed/cases/PROCESSED_20261201_1000.csv'), 'older');

    const temp = await source.move('original.csv', 'incoming', 'temp', '20261201_1000.csv');
    const processed = await source.move(temp, 'temp', 'processed', 'PROCESSED_20261201_1000.csv');

    expect(processed).toBe('PROCESSED_20261201_1000_1.csv');
    expect(await readFile(join(root, 'processed/cases/PROCESSED_20261201_1000.csv'), 'utf8')).toBe('older');
    expect(await readFile(join(root, 'processed/cases/PROCESSED_20261201_1000_1.csv'), 'utf8')).toBe('row');
  });

  it('removes a file from a named folder', async () => {
    const { root, source } = await fixture();
    await writeFile(join(root, 'error/cases/ERROR_20261201_1000.csv'), 'bad');
    await source.remove('ERROR_20261201_1000.csv', 'error');
    await expect(readFile(join(root, 'error/cases/ERROR_20261201_1000.csv'))).rejects.toThrow();
  });
});
