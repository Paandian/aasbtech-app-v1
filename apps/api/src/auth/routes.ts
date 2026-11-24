import { SignInRequestSchema } from '@aasb/contracts';
import { Router } from 'express';

import { clearRefreshCookieOptions, readCookie, refreshCookieOptions } from './cookies.js';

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

/**
 * The three public session routes. The service never touches HTTP; this file never decides a rule. Refresh and logout
 * clear the cookie on the way out, including when the call fails, so a browser cannot keep retrying a dead token.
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

  return router;
}
