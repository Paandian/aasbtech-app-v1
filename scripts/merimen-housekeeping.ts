import 'dotenv/config';

import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { env } from '../apps/api/src/config.js';
import { createPrismaClient } from '../apps/api/src/db/prisma.js';
import { runMerimenHousekeepingJobOnce } from '../apps/api/src/integrations/merimen-job.js';
import { logger } from '../apps/api/src/logger.js';
import { createDocumentStorage } from '../apps/api/src/storage/storage.js';

/**
 * One-shot Merimen housekeeping. It is a dry run unless `--apply` is passed, so a first local/UAT look never deletes
 * anything by accident.
 */
const repositoryRoot = fileURLToPath(new URL('../', import.meta.url));
const prisma = createPrismaClient();
const storage = createDocumentStorage({
  root: resolve(repositoryRoot, env.DOCS_ROOT),
  ...(env.DOCS_ACCEL_PREFIX ? { accelPrefix: env.DOCS_ACCEL_PREFIX } : {}),
});

try {
  const result = await runMerimenHousekeepingJobOnce({
    prisma,
    storage,
    env,
    logger,
    repositoryRoot,
    dryRun: !process.argv.includes('--apply'),
  });
  console.log(JSON.stringify(result, null, 2));
} catch (error) {
  logger.error({ err: error }, 'Merimen housekeeping one-shot failed');
  process.exitCode = 1;
} finally {
  await prisma.$disconnect();
}
