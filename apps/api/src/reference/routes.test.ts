import express, { type Express } from 'express';
import request from 'supertest';
import { describe, expect, it } from 'vitest';

import { errorHandler } from '../http/error-handler.js';
import { requestId } from '../http/request-id.js';

import { referenceRouter } from './routes.js';

import type { AuthContext } from '../auth/context.js';
import type { PrismaClient } from '../generated/prisma/client.js';

const manager: AuthContext = {
  user_id: 5n,
  tenant_id: 1n,
  roles: ['manager'],
  permissions: ['casefile.read.all', 'casefile.assign.editor'],
  branch_ids: [],
};

const prisma = {
  branch: { findMany: async () => [{ id: 2n, code: 'KL', name: 'HQKL' }] },
  user: { findMany: async () => [{ id: 7n, username: 'aa_jankins', full_name: 'Jankins Pereira' }] },
  department: { findMany: async () => [] },
  fileClassification: { findMany: async () => [] },
  insurer: { findMany: async () => [] },
  handler: { findMany: async () => [] },
  state: { findMany: async () => [] },
  district: { findMany: async () => [] },
} as unknown as PrismaClient;

function appWith(auth: AuthContext | null): Express {
  const app = express();
  app.use(requestId);
  app.use((req, _res, next) => {
    if (auth) req.auth = auth;
    next();
  });
  app.use('/reference', referenceRouter(prisma));
  app.use(errorHandler);
  return app;
}

describe('reference routes', () => {
  it('lists branches for a caller who may assign', async () => {
    const response = await request(appWith(manager)).get('/reference/branches');
    expect(response.status).toBe(200);
    expect(response.body.data).toEqual([{ id: 2, code: 'KL', name: 'HQKL' }]);
  });

  it('lists assignees for a role', async () => {
    const response = await request(appWith(manager)).get('/reference/assignees?role=EDITOR');
    expect(response.status).toBe(200);
    expect(response.body.data[0]).toMatchObject({ id: 7, username: 'aa_jankins' });
  });

  it('refuses a caller without an assign permission', async () => {
    const reader = { ...manager, permissions: ['casefile.read.all'] as const };
    const response = await request(appWith({ ...reader, permissions: [...reader.permissions] })).get(
      '/reference/branches',
    );
    expect(response.status).toBe(403);
    expect(response.body.error.code).toBe('FORBIDDEN');
  });

  it('lets a creator read the master lookups without an assignment permission', async () => {
    const creator = { ...manager, permissions: ['casefile.create'] as const };
    const response = await request(appWith({ ...creator, permissions: [...creator.permissions] })).get(
      '/reference/master',
    );
    expect(response.status).toBe(200);
    expect(response.body.data.states).toEqual([]);
  });

  it('lets any signed-in user read master lookups for Detail-Search', async () => {
    const reader = { ...manager, permissions: ['casefile.read.assigned'] as const };
    const response = await request(appWith({ ...reader, permissions: [...reader.permissions] })).get(
      '/reference/master',
    );
    expect(response.status).toBe(200);
  });

  it('lists branch adjusters without an assignment permission', async () => {
    const reader = { ...manager, permissions: ['casefile.read.assigned'] as const };
    const response = await request(appWith({ ...reader, permissions: [...reader.permissions] })).get(
      '/reference/adjusters?branch_id=2',
    );
    expect(response.status).toBe(200);
    expect(response.body.data[0]).toMatchObject({ id: 7, username: 'aa_jankins' });
  });

  it('rejects an unknown assignment role', async () => {
    const response = await request(appWith(manager)).get('/reference/assignees?role=PIRATE');
    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('INVALID_REQUEST');
  });
});
