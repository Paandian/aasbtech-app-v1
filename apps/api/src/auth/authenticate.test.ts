import express, { type Express } from 'express';
import request from 'supertest';
import { describe, expect, it } from 'vitest';

import { errorHandler } from '../http/error-handler.js';
import { requestId } from '../http/request-id.js';

import { authenticate, type TokenVerifier } from './authenticate.js';

import type { PrismaClient } from '../generated/prisma/client.js';

const ACTIVE_USER = {
  id: 5n,
  tenant_id: 1n,
  user_branches: [{ branch_id: 3n }],
  user_roles: [
    {
      role: {
        code: 'adjuster',
        role_permissions: [
          { permission: { code: 'casefile.read.assigned' } },
          { permission: { code: 'casefile.transition.investigate' } },
        ],
      },
    },
  ],
};

/** Only the one query authenticate makes; the rest of PrismaClient is irrelevant to this unit. */
function fakePrisma(user: typeof ACTIVE_USER | null): PrismaClient {
  return { user: { findFirst: async () => user } } as unknown as PrismaClient;
}

const verify: TokenVerifier = async (token) => (token === 'good-token' ? { user_id: 5n } : null);

function appWith(prisma: PrismaClient, verifier: TokenVerifier = verify): Express {
  const app = express();
  app.use(requestId);
  app.get('/me', authenticate(prisma, verifier), (req, res) => {
    res.json({
      user_id: String(req.auth?.user_id),
      permissions: req.auth?.permissions ?? [],
      branch_ids: (req.auth?.branch_ids ?? []).map(String),
    });
  });
  app.use(errorHandler);
  return app;
}

describe('authenticate', () => {
  it('rejects a request with no Authorization header', async () => {
    const response = await request(appWith(fakePrisma(ACTIVE_USER))).get('/me');
    expect(response.status).toBe(401);
    expect(response.body.error.code).toBe('UNAUTHENTICATED');
  });

  it('rejects a non-Bearer scheme', async () => {
    const response = await request(appWith(fakePrisma(ACTIVE_USER)))
      .get('/me')
      .set('authorization', 'Basic abc');
    expect(response.status).toBe(401);
  });

  it('rejects a token the verifier does not accept', async () => {
    const response = await request(appWith(fakePrisma(ACTIVE_USER)))
      .get('/me')
      .set('authorization', 'Bearer revoked');
    expect(response.status).toBe(401);
    expect(response.body.error.message).toMatch(/session/i);
  });

  it('rejects a valid token whose account is inactive or deleted', async () => {
    const response = await request(appWith(fakePrisma(null)))
      .get('/me')
      .set('authorization', 'Bearer good-token');
    expect(response.status).toBe(401);
    expect(response.body.error.message).toMatch(/not active/i);
  });

  it('reports an expired token distinctly from an invalid one', async () => {
    const response = await request(appWith(fakePrisma(ACTIVE_USER), async () => ({ expired: true })))
      .get('/me')
      .set('authorization', 'Bearer stale-token');
    expect(response.status).toBe(401);
    expect(response.body.error.code).toBe('TOKEN_EXPIRED');
  });

  it('resolves roles, permissions and branches from the database', async () => {
    const response = await request(appWith(fakePrisma(ACTIVE_USER)))
      .get('/me')
      .set('authorization', 'Bearer good-token');
    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      user_id: '5',
      permissions: ['casefile.read.assigned', 'casefile.transition.investigate'],
      branch_ids: ['3'],
    });
  });
});
