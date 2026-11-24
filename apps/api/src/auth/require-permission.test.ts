import express, { type Express } from 'express';
import request from 'supertest';
import { describe, expect, it } from 'vitest';

import { errorHandler } from '../http/error-handler.js';
import { requestId } from '../http/request-id.js';

import { requirePermission } from './require-permission.js';

import type { AuthContext } from './context.js';

/** A route with a permission guard, driven without a database. */
function appWith(auth: AuthContext | undefined): Express {
  const app = express();
  app.use(requestId);
  app.use((req, _res, next) => {
    if (auth) req.auth = auth;
    next();
  });
  app.get('/protected', requirePermission('casefile.create'), (_req, res) => {
    res.json({ ok: true });
  });
  app.use(errorHandler);
  return app;
}

const manager: AuthContext = {
  user_id: 1n,
  tenant_id: 1n,
  roles: ['manager'],
  permissions: ['casefile.read.all', 'casefile.create'],
  branch_ids: [],
};

const adjuster: AuthContext = {
  user_id: 2n,
  tenant_id: 1n,
  roles: ['adjuster'],
  permissions: ['casefile.read.assigned'],
  branch_ids: [],
};

describe('requirePermission', () => {
  it('allows a caller holding the permission', async () => {
    const response = await request(appWith(manager)).get('/protected');
    expect(response.status).toBe(200);
    expect(response.body).toEqual({ ok: true });
  });

  it('returns 403 with the standard envelope when the permission is missing', async () => {
    const response = await request(appWith(adjuster)).get('/protected');
    expect(response.status).toBe(403);
    expect(response.body.error.code).toBe('FORBIDDEN');
    expect(response.body.error.message).toContain('casefile.create');
    expect(response.body.request_id).toEqual(expect.any(String));
  });

  it('returns 401 when there is no auth context at all', async () => {
    const response = await request(appWith(undefined)).get('/protected');
    expect(response.status).toBe(401);
    expect(response.body.error.code).toBe('UNAUTHENTICATED');
  });
});
