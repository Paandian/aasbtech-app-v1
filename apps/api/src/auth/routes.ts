import {
  ChangePasswordRequestSchema,
  ForgotPasswordRequestSchema,
  MfaVerifyRequestSchema,
  ResetPasswordRequestSchema,
  SignInRequestSchema,
} from '@aasb/contracts';
import { Router } from 'express';

import { AppError } from '../http/errors.js';

import { clearRefreshCookieOptions, readCookie, refreshCookieOptions } from './cookies.js';

import type { AuthContext } from './context.js';
import type { AuthService, RequestContext } from './service.js';
import type { AuthSettings } from './settings.js';
import type { Request } from 'express';

export type AuthDeps = {
  service: AuthService;
  settings: AuthSettings;
};

function requestContext(req: Request): RequestContext {
  return { ip: req.ip, user_agent: req.get('user-agent') };
}

function requireAuth(req: Request): AuthContext {
  if (!req.auth) throw AppError.unauthenticated();
  return req.auth;
}

/**
 * Public session routes. The service never touches HTTP; this file never decides a rule. Refresh and logout clear the
 * cookie on the way out, including when the call fails, so a browser cannot keep retrying a dead token.
 */
export function authRouter({ service, settings }: AuthDeps): Router {
  const router = Router();

  router.use((_req, res, next) => {
    res.set('cache-control', 'no-store');
    next();
  });

  router.post('/signin', async (req, res) => {
    const input = SignInRequestSchema.parse(req.body);
    const result = await service.signIn(input, requestContext(req));

    res.cookie(settings.refreshCookieName, result.refresh_token, refreshCookieOptions(settings));
    res.status(200).json({
      access_token: result.access_token,
      expires_in: result.expires_in,
      user: result.user,
    });
  });

  router.post('/refresh', async (req, res) => {
    const token = readCookie(req.headers.cookie, settings.refreshCookieName);

    try {
      const result = await service.refresh(token, requestContext(req));
      res.cookie(settings.refreshCookieName, result.refresh_token, refreshCookieOptions(settings));
      res.status(200).json({ access_token: result.access_token, expires_in: result.expires_in });
    } catch (error) {
      res.clearCookie(settings.refreshCookieName, clearRefreshCookieOptions(settings));
      throw error;
    }
  });

  router.post('/logout', async (req, res) => {
    const token = readCookie(req.headers.cookie, settings.refreshCookieName);
    await service.logout(token, requestContext(req));

    res.clearCookie(settings.refreshCookieName, clearRefreshCookieOptions(settings));
    res.status(204).end();
  });

  // Always 204: the response must not reveal whether the email belongs to an account.
  router.post('/password/forgot', async (req, res) => {
    const input = ForgotPasswordRequestSchema.parse(req.body);
    await service.requestPasswordReset(input.email, requestContext(req), input.tenant_slug);

    res.status(204).end();
  });

  router.post('/password/reset', async (req, res) => {
    const input = ResetPasswordRequestSchema.parse(req.body);
    await service.resetPassword(input, requestContext(req));

    // The service revoked every session; drop the now-dead cookie from this browser too.
    res.clearCookie(settings.refreshCookieName, clearRefreshCookieOptions(settings));
    res.status(204).end();
  });

  return router;
}

/**
 * Signed-in account routes. Mounted after `authenticate`, so `req.auth` is always present; the explicit check keeps
 * TypeScript honest and fails closed if the order ever changes.
 */
export function accountRouter({ service, settings }: AuthDeps): Router {
  const router = Router();

  router.use((_req, res, next) => {
    res.set('cache-control', 'no-store');
    next();
  });

  router.post('/password/change', async (req, res) => {
    const auth = requireAuth(req);
    const input = ChangePasswordRequestSchema.parse(req.body);
    const refreshToken = readCookie(req.headers.cookie, settings.refreshCookieName);

    await service.changePassword(auth.user_id, input, refreshToken, requestContext(req));

    res.status(204).end();
  });

  router.post('/mfa/enrol', async (req, res) => {
    const auth = requireAuth(req);
    const result = await service.startMfaEnrolment(auth.user_id);

    res.status(200).json(result);
  });

  router.post('/mfa/verify', async (req, res) => {
    const auth = requireAuth(req);
    const input = MfaVerifyRequestSchema.parse(req.body);

    res.status(200).json(await service.confirmMfaEnrolment(auth.user_id, input.code, requestContext(req)));
  });

  // The shell calls this after a refresh on reload; it is the authoritative roles/permissions payload.
  router.get('/session', async (req, res) => {
    const auth = requireAuth(req);
    const user = await service.getSession(auth.user_id);

    if (!user) throw AppError.unauthenticated('This account is not active');
    res.status(200).json(user);
  });

  return router;
}
