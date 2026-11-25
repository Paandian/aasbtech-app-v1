import express, { type Express } from 'express';
import { pinoHttp } from 'pino-http';

import { authenticate } from './auth/authenticate.js';
import { accountRouter, authRouter } from './auth/routes.js';
import { casefileRouter } from './casefiles/routes.js';
import { createCasefileStore } from './casefiles/store.js';
import { errorHandler, notFoundHandler } from './http/error-handler.js';
import { requestId } from './http/request-id.js';
import { healthRouter } from './routes/health.js';

import type { AuthDeps } from './auth/routes.js';
import type { PrismaClient } from './generated/prisma/client.js';
import type { IncomingMessage } from 'node:http';
import type { Logger } from 'pino';

export type AppDeps = {
  prisma: PrismaClient;
  logger: Logger;
  auth: AuthDeps;
};

type MaybeIdentified = IncomingMessage & { requestId?: string };

/**
 * Builds the Express app without binding a port, so tests can drive it with Supertest and the worker (P3-12) can reuse
 * the same middleware chain.
 */
export function createApp({ prisma, logger, auth }: AppDeps): Express {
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
  app.use('/api/v1/casefiles', casefileRouter(createCasefileStore(prisma)));

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
