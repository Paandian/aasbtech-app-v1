import express, { type Express } from 'express';
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';

import { errorHandler } from '../http/error-handler.js';
import { requestId } from '../http/request-id.js';

import { accountRouter } from './routes.js';

import type { AuthContext } from './context.js';
import type { AuthService } from './service.js';
import type { AuthSettings } from './settings.js';

const settings: AuthSettings = {
  jwtSecret: 'unit-test-secret-value-that-is-at-least-32-characters',
  issuer: 'aasb-v4',
  audience: 'aasb-api',
  accessTtlSeconds: 900,
  refreshTtlDays: 7,
  refreshCookieName: 'aasb_refresh',
  refreshCookiePath: '/api/v1/auth',
  secureCookies: false,
  appEncryptionKey: Buffer.alloc(32, 3).toString('base64'),
  webUrl: 'http://localhost:5173',
  passwordResetTtlMinutes: 30,
};

const AUTH: AuthContext = {
  user_id: 7n,
  tenant_id: 1n,
  roles: ['manager'],
  permissions: [],
  branch_ids: [],
};

const TENANT = {
  id: 1,
  code: 'AASB',
  name: 'AASB Adjusters',
  slug: 'aasb',
  short_name: 'AASB',
  footer_note: 'Licensed Loss Adjusters & Investigators',
  logo_url: null,
};

function makeService() {
  const signIn = vi.fn(async () => ({
    access_token: 'access',
    expires_in: 900,
    refresh_token: 'refresh',
    user: {
      id: 7,
      username: 'manager',
      full_name: 'Manager',
      roles: ['manager' as const],
      permissions: [],
      tenant: TENANT,
    },
  }));
  const refresh = vi.fn(async () => ({ access_token: 'access', expires_in: 900, refresh_token: 'refresh' }));
  const logout = vi.fn(async () => undefined);
  const changePassword = vi.fn(async () => undefined);
  const requestPasswordReset = vi.fn(async () => undefined);
  const sendPasswordResetLink = vi.fn(async () => true);
  const resetPassword = vi.fn(async () => undefined);
  const startMfaEnrolment = vi.fn(async () => ({
    secret: 'JBSWY3DPEHPK3PXP',
    otpauth_url: 'otpauth://totp/AASB:manager@aasb.local?secret=JBSWY3DPEHPK3PXP&issuer=AASB',
  }));
  const confirmMfaEnrolment = vi.fn(async () => ({ recovery_codes: ['ABCDE-FGHIJ'] }));
  const getSession = vi.fn(async () => ({
    id: 7,
    username: 'manager',
    full_name: 'Manager',
    roles: ['manager' as const],
    permissions: [] as [],
    tenant: TENANT,
  }));
  const verifyAccessToken = vi.fn(async () => null);

  const service: AuthService = {
    signIn,
    refresh,
    logout,
    changePassword,
    requestPasswordReset,
    sendPasswordResetLink,
    resetPassword,
    startMfaEnrolment,
    confirmMfaEnrolment,
    getSession,
    verifyAccessToken,
  };

  return {
    service,
    changePassword,
    startMfaEnrolment,
    confirmMfaEnrolment,
    getSession,
  };
}

/** The real app mounts `authenticate` before this router; `authenticated` stands in for that middleware. */
function makeApp(service: AuthService, authenticated: boolean): Express {
  const app = express();
  app.use(requestId);
  app.use(express.json());
  app.use((req, _res, next) => {
    if (authenticated) req.auth = AUTH;
    next();
  });
  app.use('/api/v1/auth', accountRouter({ service, settings }));
  app.use(errorHandler);
  return app;
}

describe('account routes', () => {
  it('rejects every account route without an auth context', async () => {
    const { service } = makeService();
    const app = makeApp(service, false);

    const change = await request(app)
      .post('/api/v1/auth/password/change')
      .send({ current_password: 'old-password', new_password: 'new-password-1' });
    expect(change.status).toBe(401);
    expect(change.body.error.code).toBe('UNAUTHENTICATED');

    expect((await request(app).post('/api/v1/auth/mfa/enrol')).status).toBe(401);
    expect((await request(app).post('/api/v1/auth/mfa/verify').send({ code: '123456' })).status).toBe(401);
  });

  it('changes the password for the signed-in user and keeps the cookie family', async () => {
    const { service, changePassword } = makeService();

    const response = await request(makeApp(service, true))
      .post('/api/v1/auth/password/change')
      .set('cookie', 'aasb_refresh=current-token')
      .send({ current_password: 'old-password', new_password: 'new-password-1' });

    expect(response.status).toBe(204);
    expect(changePassword).toHaveBeenCalledWith(
      7n,
      { current_password: 'old-password', new_password: 'new-password-1' },
      'current-token',
      expect.anything(),
    );
  });

  it('validates the new password length', async () => {
    const { service, changePassword } = makeService();

    const response = await request(makeApp(service, true))
      .post('/api/v1/auth/password/change')
      .send({ current_password: 'old-password', new_password: 'short' });

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('VALIDATION_FAILED');
    expect(changePassword).not.toHaveBeenCalled();
  });

  it('returns the enrolment secret and URI', async () => {
    const { service, startMfaEnrolment } = makeService();

    const response = await request(makeApp(service, true)).post('/api/v1/auth/mfa/enrol');

    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      secret: 'JBSWY3DPEHPK3PXP',
      otpauth_url: 'otpauth://totp/AASB:manager@aasb.local?secret=JBSWY3DPEHPK3PXP&issuer=AASB',
    });
    expect(startMfaEnrolment).toHaveBeenCalledWith(7n);
  });

  it('confirms enrolment and returns the recovery codes once', async () => {
    const { service, confirmMfaEnrolment } = makeService();

    const response = await request(makeApp(service, true)).post('/api/v1/auth/mfa/verify').send({ code: '123456' });

    expect(response.status).toBe(200);
    expect(response.body).toEqual({ recovery_codes: ['ABCDE-FGHIJ'] });
    expect(confirmMfaEnrolment).toHaveBeenCalledWith(7n, '123456', expect.anything());
  });

  it('rejects a non-numeric verification code', async () => {
    const { service, confirmMfaEnrolment } = makeService();

    const response = await request(makeApp(service, true)).post('/api/v1/auth/mfa/verify').send({ code: 'abcdef' });

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('VALIDATION_FAILED');
    expect(confirmMfaEnrolment).not.toHaveBeenCalled();
  });

  it('returns the session payload to a signed-in caller', async () => {
    const { service, getSession } = makeService();

    const response = await request(makeApp(service, true)).get('/api/v1/auth/session');

    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      id: 7,
      username: 'manager',
      full_name: 'Manager',
      roles: ['manager'],
      permissions: [],
      tenant: TENANT,
    });
    expect(getSession).toHaveBeenCalledWith(7n);
  });

  it('refuses the session route without an auth context', async () => {
    const { service } = makeService();

    const response = await request(makeApp(service, false)).get('/api/v1/auth/session');

    expect(response.status).toBe(401);
    expect(response.body.error.code).toBe('UNAUTHENTICATED');
  });
});
