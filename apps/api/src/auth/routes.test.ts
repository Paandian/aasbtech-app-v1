import express, { type Express } from 'express';
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';

import { errorHandler, notFoundHandler } from '../http/error-handler.js';
import { AppError } from '../http/errors.js';
import { requestId } from '../http/request-id.js';

import { authRouter } from './routes.js';

import type { AuthService, RequestContext, SignInResult } from './service.js';
import type { AuthSettings } from './settings.js';
import type { SignInRequest } from '@aasb/contracts';

const settings: AuthSettings = {
  jwtSecret: 'unit-test-secret-value-that-is-at-least-32-characters',
  issuer: 'aasb-v4',
  audience: 'aasb-api',
  accessTtlSeconds: 900,
  refreshTtlDays: 7,
  refreshCookieName: 'aasb_refresh',
  refreshCookiePath: '/api/v1/auth',
  secureCookies: false,
};

const SESSION_USER = {
  id: 7,
  username: 'manager',
  full_name: 'Manager',
  roles: ['manager' as const],
  permissions: ['casefile.create' as const],
};

const SIGN_IN_RESULT: SignInResult = {
  access_token: 'access-1',
  expires_in: 900,
  refresh_token: 'refresh-1',
  user: SESSION_USER,
};

function makeService() {
  const signIn = vi.fn(async (_input: SignInRequest, _context: RequestContext) => SIGN_IN_RESULT);
  const refresh = vi.fn(async (_token: string | null, _context: RequestContext) => ({
    access_token: 'access-2',
    expires_in: 900,
    refresh_token: 'refresh-2',
  }));
  const logout = vi.fn(async (_token: string | null, _context: RequestContext) => undefined);
  const verifyAccessToken = vi.fn(async () => null);

  const service: AuthService = { signIn, refresh, logout, verifyAccessToken };
  return { service, signIn, refresh, logout };
}

function makeApp(service: AuthService): Express {
  const app = express();
  app.use(requestId);
  app.use(express.json());
  app.use('/api/v1/auth', authRouter({ service, settings }));
  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}

function setCookieOf(response: request.Response): string {
  const header = response.headers['set-cookie'];
  return Array.isArray(header) ? (header[0] ?? '') : String(header ?? '');
}

describe('auth routes', () => {
  it('signs in, sets the refresh cookie and returns the session', async () => {
    const { service, signIn } = makeService();

    const response = await request(makeApp(service))
      .post('/api/v1/auth/signin')
      .send({ email: 'manager@aasb.local', password: 'correct' });

    expect(response.status).toBe(200);
    expect(response.body).toEqual({ access_token: 'access-1', expires_in: 900, user: SESSION_USER });
    expect(response.headers['cache-control']).toBe('no-store');
    expect(signIn).toHaveBeenCalledTimes(1);

    const cookie = setCookieOf(response);
    expect(cookie).toContain('aasb_refresh=refresh-1');
    expect(cookie).toContain('Path=/api/v1/auth');
    expect(cookie).toContain('HttpOnly');
    expect(cookie).toContain('SameSite=Lax');
  });

  it('rejects a malformed body with the standard validation envelope', async () => {
    const { service, signIn } = makeService();

    const response = await request(makeApp(service))
      .post('/api/v1/auth/signin')
      .send({ email: 'not-an-email', password: 'x' });

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('VALIDATION_FAILED');
    expect(signIn).not.toHaveBeenCalled();
  });

  it('rotates the cookie on refresh', async () => {
    const { service, refresh } = makeService();

    const response = await request(makeApp(service))
      .post('/api/v1/auth/refresh')
      .set('cookie', 'theme=dark; aasb_refresh=old-token');

    expect(response.status).toBe(200);
    expect(response.body).toEqual({ access_token: 'access-2', expires_in: 900 });
    expect(refresh).toHaveBeenCalledWith('old-token', expect.anything());
    expect(setCookieOf(response)).toContain('aasb_refresh=refresh-2');
  });

  it('clears the cookie when refresh fails', async () => {
    const { service, refresh } = makeService();
    refresh.mockRejectedValueOnce(new AppError('TOKEN_EXPIRED', 'Session expired, sign in again'));

    const response = await request(makeApp(service))
      .post('/api/v1/auth/refresh')
      .set('cookie', 'aasb_refresh=dead-token');

    expect(response.status).toBe(401);
    expect(response.body.error.code).toBe('TOKEN_EXPIRED');
    const cookie = setCookieOf(response);
    expect(cookie).toContain('aasb_refresh=;');
    expect(cookie).toContain('Expires=Thu, 01 Jan 1970');
  });

  it('logs out with 204 and clears the cookie', async () => {
    const { service, logout } = makeService();

    const response = await request(makeApp(service))
      .post('/api/v1/auth/logout')
      .set('cookie', 'aasb_refresh=refresh-1');

    expect(response.status).toBe(204);
    expect(response.text).toBe('');
    expect(logout).toHaveBeenCalledWith('refresh-1', expect.anything());
    expect(setCookieOf(response)).toContain('aasb_refresh=;');
  });

  it('passes a missing cookie through as null and still logs out cleanly', async () => {
    const { service, refresh, logout } = makeService();

    await request(makeApp(service)).post('/api/v1/auth/refresh');
    expect(refresh).toHaveBeenCalledWith(null, expect.anything());

    const response = await request(makeApp(service)).post('/api/v1/auth/logout');
    expect(response.status).toBe(204);
    expect(logout).toHaveBeenCalledWith(null, expect.anything());
  });
});
