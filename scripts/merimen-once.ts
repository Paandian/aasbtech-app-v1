import 'dotenv/config';

import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { env } from '../apps/api/src/config.js';
import { createPrismaClient } from '../apps/api/src/db/prisma.js';
import { runMerimenJobOnce } from '../apps/api/src/integrations/merimen-job.js';
import { logger } from '../apps/api/src/logger.js';
import { createDocumentStorage } from '../apps/api/src/storage/storage.js';

/**
 * One-shot Merimen ingest for development/UAT. It reads the local folder by default (`data/integration`), forces the
 * job even when the production switch is off, and never touches a remote SFTP host unless MERIMEN_SOURCE=sftp is set.
 */
const repositoryRoot = fileURLToPath(new URL('../', import.meta.url));
const prisma = createPrismaClient();
const storage = createDocumentStorage({
  root: resolve(repositoryRoot, env.DOCS_ROOT),
  ...(env.DOCS_ACCEL_PREFIX ? { accelPrefix: env.DOCS_ACCEL_PREFIX } : {}),
});

try {
  const result = await runMerimenJobOnce({
    prisma,
    storage,
    env,
    logger,
    repositoryRoot,
    force: true,
  });
  console.log(JSON.stringify(result, null, 2));
  if (result.failed > 0) process.exitCode = 1;
} catch (error) {
  logger.error({ err: error }, 'Merimen one-shot failed');
  process.exitCode = 1;
} finally {
  await prisma.$disconnect();
}
