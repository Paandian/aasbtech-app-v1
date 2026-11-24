import express, { type Express } from 'express';
import { pinoHttp } from 'pino-http';

import { errorHandler, notFoundHandler } from './http/error-handler.js';
import { requestId } from './http/request-id.js';
import { healthRouter } from './routes/health.js';

import type { PrismaClient } from './generated/prisma/client.js';
import type { IncomingMessage } from 'node:http';
import type { Logger } from 'pino';

export type AppDeps = {
  prisma: PrismaClient;
  logger: Logger;
};

type MaybeIdentified = IncomingMessage & { requestId?: string };

/**
 * Builds the Express app without binding a port, so tests can drive it with Supertest and the worker (P3-12) can reuse
 * the same middleware chain.
 */
export function createApp({ prisma, logger }: AppDeps): Express {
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

  // Feature routers mount under /api/v1 from P3-10 onward. Until then, everything below is a standard 404.

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
