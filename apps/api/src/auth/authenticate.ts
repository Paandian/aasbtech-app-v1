import { AppError } from '../http/errors.js';

import { loadAuthContext } from './context.js';

import type { PrismaClient } from '../generated/prisma/client.js';
import type { TokenVerification } from './tokens.js';
import type { RequestHandler } from 'express';

/** Verifies an access token: a user id, an explicit expiry, or null for anything unacceptable. */
export type TokenVerifier = (token: string) => Promise<TokenVerification | null>;

function bearerToken(header: string | undefined): string | null {
  if (!header) return null;
  const [scheme, ...rest] = header.split(' ');
  if (scheme?.toLowerCase() !== 'bearer' || rest.length === 0) return null;
  const token = rest.join(' ').trim();
  return token.length > 0 ? token : null;
}

/**
 * Establishes `req.auth` from the Authorization header. Everything downstream — permission checks, row scope,
 * audit — reads from it and never from the request body or query.
 */
export function authenticate(prisma: PrismaClient, verify: TokenVerifier): RequestHandler {
  return async (req, _res, next) => {
    const token = bearerToken(req.header('authorization'));
    if (!token) throw AppError.unauthenticated();

    const claims = await verify(token);
    if (!claims) throw AppError.unauthenticated('Session expired, sign in again');
    if ('expired' in claims) throw new AppError('TOKEN_EXPIRED', 'Session expired, sign in again');

    const auth = await loadAuthContext(prisma, claims.user_id);
    if (!auth) throw AppError.unauthenticated('This account is not active');

    req.auth = auth;
    next();
  };
}
