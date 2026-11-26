import express from 'express';
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';

import { errorHandler } from '../http/error-handler.js';

import { bulletinRouter } from './routes.js';

import type { AuthContext } from '../auth/context.js';
import type { BulletinService } from './service.js';
import type { BulletinFeedItem } from '@aasb/contracts';

const auth: AuthContext = {
  user_id: 2n,
  tenant_id: 1n,
  roles: ['manager'],
  permissions: ['casefile.read.all'],
  branch_ids: [10n],
};

function appWith(context: AuthContext | null, workspaceFeed: BulletinService['workspaceFeed'] = async () => []) {
  const service = { workspaceFeed } as unknown as BulletinService;
  const app = express();
  app.use((req, _res, next) => {
    if (context) req.auth = context;
    next();
  });
  app.use('/bulletins', bulletinRouter(service));
  app.use(errorHandler);
  return { app, workspaceFeed };
}

describe('workspace bulletin route', () => {
  it('returns the feed scoped to the caller', async () => {
    const workspaceFeed = vi.fn(async (): Promise<BulletinFeedItem[]> => [
      { id: 1, title: 'Notice', body: 'Body', severity: 'info', starts_at: null, expires_at: null },
    ]);
    const { app } = appWith(auth, workspaceFeed);

    const response = await request(app).get('/bulletins');

    expect(response.status).toBe(200);
    expect(response.body.data).toHaveLength(1);
    expect(workspaceFeed).toHaveBeenCalledWith(auth);
  });

  it('refuses an unauthenticated caller', async () => {
    const { app } = appWith(null);

    const response = await request(app).get('/bulletins');

    expect(response.status).toBe(401);
    expect(response.body.error.code).toBe('UNAUTHENTICATED');
  });
});
