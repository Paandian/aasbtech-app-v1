import express, { type Express } from 'express';
import request from 'supertest';
import { describe, expect, it } from 'vitest';

import { errorHandler } from '../http/error-handler.js';
import { requestId } from '../http/request-id.js';

import { notificationRouter } from './routes.js';

import type { AuthContext } from '../auth/context.js';
import type { NotificationService } from './service.js';

const auth: AuthContext = {
  user_id: 5n,
  tenant_id: 1n,
  roles: ['adjuster'],
  permissions: [],
  branch_ids: [],
};

function appWith(service: Partial<NotificationService> = {}, context: AuthContext | null = auth): Express {
  const defaults: NotificationService = {
    list: async () => ({
      data: [
        {
          id: 1,
          template_code: 'CLAIM_MESSAGE',
          payload: { group_id: 2491, body: 'Please correct Section B.' },
          created_at: '2026-11-29T00:00:00.000Z',
          read_at: null,
        },
      ],
      unread: 1,
    }),
    markRead: async () => undefined,
    markAllRead: async () => 3,
    delete: async () => undefined,
    deleteMany: async (_auth, ids) => ids.length,
  };

  const app = express();
  app.use(requestId);
  app.use(express.json());
  app.use((req, _res, next) => {
    if (context) req.auth = context;
    next();
  });
  app.use('/notifications', notificationRouter({ ...defaults, ...service }));
  app.use(errorHandler);
  return app;
}

describe('notifications', () => {
  it('returns the bell feed and unread count', async () => {
    const response = await request(appWith()).get('/notifications?limit=5');
    expect(response.status).toBe(200);
    expect(response.body.unread).toBe(1);
    expect(response.body.data[0].template_code).toBe('CLAIM_MESSAGE');
  });

  it('marks one notification read', async () => {
    const response = await request(appWith()).post('/notifications/1/read');
    expect(response.status).toBe(204);
  });

  it('marks all read and reports the count', async () => {
    const response = await request(appWith()).post('/notifications/read-all');
    expect(response.status).toBe(200);
    expect(response.body.data.updated).toBe(3);
  });

  it('deletes selected notifications and one notification', async () => {
    const selected = await request(appWith())
      .post('/notifications/delete')
      .send({ ids: [1, 2] });
    expect(selected.status).toBe(200);
    expect(selected.body.data.deleted).toBe(2);

    const one = await request(appWith()).delete('/notifications/1');
    expect(one.status).toBe(204);
  });

  it('rejects an unauthenticated caller', async () => {
    const response = await request(appWith({}, null)).get('/notifications');
    expect(response.status).toBe(401);
  });
});
