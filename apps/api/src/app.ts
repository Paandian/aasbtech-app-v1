import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import express, { type Express } from 'express';
import { pinoHttp } from 'pino-http';

import { createAdminAuditService } from './admin/audit-log.js';
import { createAdminMasterService } from './admin/master.js';
import { adminRouter } from './admin/routes.js';
import { createAdminUserService } from './admin/users.js';
import { authenticate } from './auth/authenticate.js';
import { accountRouter, authRouter } from './auth/routes.js';
import { createCasefileActivityService } from './casefiles/activity.js';
import { createCasefileCommentService } from './casefiles/comments.js';
import { casefileRouter } from './casefiles/routes.js';
import { createCasefileStore } from './casefiles/store.js';
import { createTransitionService } from './casefiles/transitions.js';
import { createCasefileUpdateService } from './casefiles/update.js';
import { env } from './config.js';
import { documentRouter } from './documents/routes.js';
import { createDocumentStore } from './documents/store.js';
import { errorHandler, notFoundHandler } from './http/error-handler.js';
import { requestId } from './http/request-id.js';
import { referenceRouter } from './reference/routes.js';
import { healthRouter } from './routes/health.js';
import { createDocumentStorage, type DocumentStorage } from './storage/storage.js';

import type { AuthDeps } from './auth/routes.js';
import type { PrismaClient } from './generated/prisma/client.js';
import type { IncomingMessage } from 'node:http';
import type { Logger } from 'pino';

export type AppDeps = {
  prisma: PrismaClient;
  logger: Logger;
  auth: AuthDeps;
  /** Injectable so tests use an in-memory provider instead of the 149 GB volume. */
  storage?: DocumentStorage;
};

type MaybeIdentified = IncomingMessage & { requestId?: string };

/**
 * Builds the Express app without binding a port, so tests can drive it with Supertest and the worker (P3-12) can reuse
 * the same middleware chain.
 */
export function createApp({ prisma, logger, auth, storage }: AppDeps): Express {
  const app = express();

  app.disable('x-powered-by');
  /** Behind Nginx; the client IP in the audit log comes from X-Forwarded-For. */
  app.set('trust proxy', 1);

  app.use(requestId);
  app.use(
    pinoHttp({
      logger,
      genReqId: (req) => (req as MaybeIdentified).requestId ?? 'unknown',
      autoLogging: { ignore: (req) => req.url === '/healthz' || req.url === '/readyz' },
    }),
  );
  app.use(express.json({ limit: '1mb' }));

  app.use(healthRouter(prisma));

  // Public: sign-in, refresh, logout.
  app.use('/api/v1/auth', authRouter(auth));

  // Everything else under /api/v1 requires a verified access token. Feature routers mount below this line.
  app.use('/api/v1', authenticate(prisma, auth.service.verifyAccessToken));

  // Signed-in account routes: password change, two-factor enrolment.
  app.use('/api/v1/auth', accountRouter(auth));

  // Read-only casefile access (Phase 5 slice 1); write paths land with the lifecycle slice.
  app.use(
    '/api/v1/casefiles',
    casefileRouter(
      createCasefileStore(prisma),
      createTransitionService(prisma),
      createCasefileUpdateService(prisma),
      createCasefileCommentService(prisma),
      createCasefileActivityService(prisma),
    ),
  );

  // Pickers for the assignment dialogs (branches, eligible people).
  app.use('/api/v1/reference', referenceRouter(prisma));

  // Administration. The router checks any admin permission; each module adds its own. No second guard chain.
  app.use(
    '/api/v1/admin',
    adminRouter({
      prisma,
      users: createAdminUserService(prisma, {
        logger,
        encryptionKey: auth.settings.appEncryptionKey,
        auth: auth.service,
      }),
      master: createAdminMasterService(prisma, logger),
      audit: createAdminAuditService(prisma),
    }),
  );

  // Document metadata and downloads. The storage provider is the only thing that knows where bytes live.
  // DOCS_ROOT is written relative to the repository root (e.g. `data/docs`), not to this package's working directory.
  const repositoryRoot = fileURLToPath(new URL('../../../', import.meta.url));

  app.use(
    '/api/v1',
    documentRouter(
      createDocumentStore(prisma),
      storage ??
        createDocumentStorage({
          root: resolve(repositoryRoot, env.DOCS_ROOT),
          ...(env.DOCS_ACCEL_PREFIX ? { accelPrefix: env.DOCS_ACCEL_PREFIX } : {}),
        }),
    ),
  );

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
