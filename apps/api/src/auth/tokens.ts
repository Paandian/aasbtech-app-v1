import { errors, jwtVerify, SignJWT } from 'jose';

import type { AuthSettings } from './settings.js';

/**
 * `expired` is distinct from `null`: the client is told TOKEN_EXPIRED (try the refresh cookie) instead of
 * UNAUTHENTICATED (sign in again). Both are 401.
 */
export type TokenVerification = { user_id: bigint } | { expired: true };

export type TokenService = {
  signAccessToken(userId: bigint): Promise<{ token: string; expiresIn: number }>;
  verifyAccessToken(token: string): Promise<TokenVerification | null>;
};

/**
 * HS256 with one shared secret, which is enough for a single API process and its clients. `iss`/`aud` are verified so a
 * token minted for another service with the same secret is rejected.
 *
 * `now` is injectable so expiry can be tested without sleeping.
 */
export function createTokenService(settings: AuthSettings, now: () => Date = () => new Date()): TokenService {
  const key = new TextEncoder().encode(settings.jwtSecret);
  const verification = { issuer: settings.issuer, audience: settings.audience, algorithms: ['HS256'] };

  return {
    async signAccessToken(userId) {
      const issuedAt = Math.floor(now().getTime() / 1000);
      const token = await new SignJWT({})
        .setProtectedHeader({ alg: 'HS256', typ: 'JWT' })
        .setSubject(String(userId))
        .setIssuedAt(issuedAt)
        .setIssuer(settings.issuer)
        .setAudience(settings.audience)
        .setExpirationTime(issuedAt + settings.accessTtlSeconds)
        .sign(key);

      return { token, expiresIn: settings.accessTtlSeconds };
    },

    async verifyAccessToken(token) {
      try {
        const { payload } = await jwtVerify(token, key, { ...verification, currentDate: now() });
        const subject = payload.sub;
        if (typeof subject !== 'string' || !/^[1-9][0-9]*$/.test(subject)) return null;
        return { user_id: BigInt(subject) };
      } catch (error) {
        if (error instanceof errors.JWTExpired) return { expired: true };
        return null;
      }
    },
  };
}
