import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import express, { type Express } from 'express';
import { pinoHttp } from 'pino-http';

import { createAccountProfileService } from './account/profile.js';
import { accountProfileRouter } from './account/routes.js';
import { createAdminAuditService } from './admin/audit-log.js';
import { createAdminEmailService } from './admin/email.js';
import { createAdminIntegrationsService } from './admin/integrations.js';
import { createAdminJobsService } from './admin/jobs.js';
import { createAdminMasterService } from './admin/master.js';
import { createAdminOperationsService } from './admin/operations.js';
import { adminRouter } from './admin/routes.js';
import { createAdminSessionsService } from './admin/sessions.js';
import { createAdminSettingsService } from './admin/settings.js';
import { createAdminTenantService } from './admin/tenant.js';
import { createAdminUserService } from './admin/users.js';
import { authenticate } from './auth/authenticate.js';
import { accountRouter, authRouter } from './auth/routes.js';
import { bulletinRouter } from './bulletins/routes.js';
import { createBulletinService } from './bulletins/service.js';
import { createAcknowledgementService } from './casefiles/acknowledgement.js';
import { createCasefileActivityService } from './casefiles/activity.js';
import { createCasefileBulkService } from './casefiles/bulk.js';
import { createCasefileCommentService } from './casefiles/comments.js';
import { createCasefileCreateService } from './casefiles/create.js';
import { createCasefileFraudService } from './casefiles/fraud.js';
import { createCasefileNricService } from './casefiles/nric.js';
import { casefileRouter } from './casefiles/routes.js';
import { createCasefileStore } from './casefiles/store.js';
import { createCasefileTransferService } from './casefiles/transfers.js';
import { createTransitionService } from './casefiles/transitions.js';
import { createCasefileUpdateService } from './casefiles/update.js';
import { createClaimCommandService } from './claims/commands.js';
import { claimRouter } from './claims/routes.js';
import { createClaimStore } from './claims/store.js';
import { env } from './config.js';
import { createDirectorDashboardService } from './dashboard/director.js';
import { dashboardRouter } from './dashboard/routes.js';
import { documentRouter } from './documents/routes.js';
import { createDocumentStore } from './documents/store.js';
import { errorHandler, notFoundHandler } from './http/error-handler.js';
import { requestId } from './http/request-id.js';
import { merimenSourceFromEnv } from './integrations/merimen-ingest.js';
import { mailSettingsFromEnv } from './mail/settings.js';
import { notificationRouter } from './notifications/routes.js';
import { createNotificationService } from './notifications/service.js';
import { referenceRouter } from './reference/routes.js';
import { reportRouter } from './reports/routes.js';
import { createReportService } from './reports/service.js';
import { healthRouter } from './routes/health.js';
import { createDocumentStorage, type DocumentStorage } from './storage/storage.js';
import { createMaintenanceService, maintenanceGuard } from './system/maintenance.js';
import { publicSystemRouter } from './system/routes.js';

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

  const repositoryRoot = fileURLToPath(new URL('../../../', import.meta.url));
  const documentStorage =
    storage ??
    createDocumentStorage({
      root: resolve(repositoryRoot, env.DOCS_ROOT),
      ...(env.DOCS_ACCEL_PREFIX ? { accelPrefix: env.DOCS_ACCEL_PREFIX } : {}),
    });
  const mailSettings = mailSettingsFromEnv(env);
  const maintenance = createMaintenanceService(prisma);
  const tenant = createAdminTenantService(prisma, logger);
  const bulletins = createBulletinService(prisma, logger);
  const casefileCreate = createCasefileCreateService(prisma);
  const openMerimenSource = (): ReturnType<typeof merimenSourceFromEnv> =>
    merimenSourceFromEnv({
      source: env.MERIMEN_SOURCE,
      localRoot: env.MERIMEN_LOCAL_ROOT,
      repositoryRoot,
      sftp: {
        host: env.MERIMEN_SFTP_HOST,
        port: env.MERIMEN_SFTP_PORT,
        username: env.MERIMEN_SFTP_USERNAME,
        password: env.MERIMEN_SFTP_PASSWORD,
        incoming: env.MERIMEN_SFTP_INCOMING_DIR,
        temp: env.MERIMEN_SFTP_TEMP_DIR,
        processed: env.MERIMEN_SFTP_PROCESSED_DIR,
        error: env.MERIMEN_SFTP_ERROR_DIR,
      },
    });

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

  // Public before authentication: the sign-in page needs the banner, tenant branding and bulletins even with no session.
  app.use('/api/v1/public', publicSystemRouter({ maintenance, tenant, bulletins }));

  // Public: sign-in, refresh, logout.
  app.use('/api/v1/auth', authRouter(auth));

  // Everything else under /api/v1 requires a verified access token. Feature routers mount below this line.
  app.use('/api/v1', authenticate(prisma, auth.service.verifyAccessToken));

  // Signed-in account routes: password change, two-factor enrolment.
  app.use('/api/v1/auth', accountRouter(auth));

  // The signed-in user's self-service profile and avatar.
  app.use('/api/v1/account', accountProfileRouter(createAccountProfileService(prisma, documentStorage, logger)));

  // The signed-in user's in-app notification bell.
  app.use('/api/v1/notifications', notificationRouter(createNotificationService(prisma)));

  // Maintenance pauses every feature route for non-super users; super administrators keep access to turn it off.
  app.use('/api/v1', maintenanceGuard(maintenance));

  // Active, in-window notices for the signed-in workspace, scoped to the user's roles and branches.
  app.use('/api/v1/bulletins', bulletinRouter(bulletins));

  // Read-only casefile access (Phase 5 slice 1); write paths land with the lifecycle slice.
  app.use(
    '/api/v1/casefiles',
    casefileRouter(
      createCasefileStore(prisma),
      createTransitionService(prisma),
      createCasefileUpdateService(prisma),
      createCasefileCommentService(prisma),
      createCasefileActivityService(prisma),
      casefileCreate,
      createCasefileTransferService(prisma),
      createCasefileNricService(prisma, auth.settings.appEncryptionKey),
      createAcknowledgementService(prisma),
      createCasefileFraudService(prisma),
      createCasefileBulkService(prisma, createTransitionService(prisma)),
    ),
  );

  // Pickers for the assignment dialogs (branches, eligible people).
  app.use('/api/v1/reference', referenceRouter(prisma));

  // V3 compliance reports: the JSON table and the exact Excel template per report.
  app.use('/api/v1/reports', reportRouter(createReportService(prisma), prisma));

  // Firm-wide, read-only Director scorecard.
  app.use('/api/v1/dashboard', dashboardRouter(createDirectorDashboardService(prisma)));

  // Monthly claims: groups, Sections A/B/C, notes, receipts and the approval chain.
  app.use('/api/v1/claims', claimRouter(createClaimStore(prisma), createClaimCommandService(prisma), documentStorage));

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
      system: {
        settings: createAdminSettingsService(prisma, {
          logger,
          maintenance,
          accessTtlSeconds: auth.settings.accessTtlSeconds,
          refreshTtlDays: auth.settings.refreshTtlDays,
          passwordResetTtlMinutes: auth.settings.passwordResetTtlMinutes,
          mail: mailSettings,
          release: env.APP_RELEASE,
          webUrl: auth.settings.webUrl,
        }),
        email: createAdminEmailService(prisma, { logger, mail: mailSettings }),
        jobs: createAdminJobsService(prisma, logger),
        sessions: createAdminSessionsService(prisma, logger),
        operations: createAdminOperationsService(prisma, {
          storage: documentStorage,
          release: env.APP_RELEASE,
        }),
      },
      integrations: createAdminIntegrationsService(prisma, logger, casefileCreate, {
        storage: documentStorage,
        openSource: openMerimenSource,
      }),
      tenant,
      bulletins,
    }),
  );

  // Document metadata and downloads. The storage provider is the only thing that knows where bytes live.
  app.use('/api/v1', documentRouter(createDocumentStore(prisma), documentStorage));

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
