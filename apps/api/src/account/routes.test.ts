import { Readable } from 'node:stream';

import express, { type Express } from 'express';
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';

import { errorHandler } from '../http/error-handler.js';
import { requestId } from '../http/request-id.js';

import { accountProfileRouter } from './routes.js';

import type { AuthContext } from '../auth/context.js';
import type { AccountProfileService } from './profile.js';
import type { AccountProfile } from '@aasb/contracts';

const auth: AuthContext = {
  user_id: 5n,
  tenant_id: 1n,
  roles: ['manager'],
  permissions: [],
  branch_ids: [],
};

const profile: AccountProfile = {
  id: 5,
  username: 'manager',
  full_name: 'A Manager',
  email: 'manager@example.test',
  phone: null,
  position: 'Manager',
  employee_id: 'E-1',
  user_code: 'U-1',
  address: null,
  emergency_contact_name: null,
  emergency_contact_phone: null,
  roles: ['manager'],
  branches: [],
  departments: [],
  photo_key: null,
  nric_on_file: false,
  mfa_enabled: false,
  tat_alerts_on_login: true,
};

function appWith(service: Partial<AccountProfileService> = {}): Express {
  const base: AccountProfileService = {
    get: async () => profile,
    update: async () => profile,
    uploadPhoto: async () => ({ ...profile, photo_key: 'profiles/5/new.png' }),
    removePhoto: async () => profile,
    readPhoto: async () => null,
  };
  const app = express();
  app.use(requestId);
  app.use(express.json());
  app.use((req, _res, next) => {
    req.auth = auth;
    next();
  });
  app.use('/account', accountProfileRouter({ ...base, ...service }));
  app.use(errorHandler);
  return app;
}

describe('account profile routes', () => {
  it('returns the caller profile', async () => {
    const response = await request(appWith()).get('/account/profile');
    expect(response.status).toBe(200);
    expect(response.body.data).toMatchObject({ id: 5, full_name: 'A Manager' });
  });

  it('rejects an empty profile patch', async () => {
    const response = await request(appWith()).patch('/account/profile').send({});
    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('VALIDATION_FAILED');
  });

  it('uploads an image and returns the new profile', async () => {
    const uploadPhoto = vi.fn(async () => ({ ...profile, photo_key: 'profiles/5/new.png' }));
    const response = await request(appWith({ uploadPhoto }))
      .post('/account/photo')
      .attach('file', Buffer.from('png!'), { filename: 'avatar.png', contentType: 'image/png' });

    expect(response.status).toBe(201);
    expect(response.body.data.photo_key).toBe('profiles/5/new.png');
    expect(uploadPhoto).toHaveBeenCalledOnce();
  });

  it('returns 404 when there is no avatar', async () => {
    const response = await request(appWith()).get('/account/photo');
    expect(response.status).toBe(404);
  });

  it('streams an existing avatar', async () => {
    const response = await request(
      appWith({
        readPhoto: async () => ({
          kind: 'stream',
          stream: Readable.from([Buffer.from('png!')]),
          size: 4,
          mime_type: 'image/png',
        }),
      }),
    ).get('/account/photo');

    expect(response.status).toBe(200);
    expect(response.headers['content-type']).toBe('image/png');
    expect(response.headers['cache-control']).toContain('private');
  });
});
