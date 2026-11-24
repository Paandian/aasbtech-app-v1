import type { Env } from '../config.js';

/**
 * Everything the auth service and its routes need, built once at boot. Keeping it an object rather than reading
 * `env` inside the service is what lets the tests drive sign-in without a real secret or clock.
 */
export type AuthSettings = {
  jwtSecret: string;
  issuer: string;
  audience: string;
  accessTtlSeconds: number;
  refreshTtlDays: number;
  refreshCookieName: string;
  refreshCookiePath: string;
  /** Only over HTTPS. Off in development, where the API is plain http on localhost. */
  secureCookies: boolean;
  appEncryptionKey: string;
  webUrl: string;
  passwordResetTtlMinutes: number;
};

/** Named so a stray `refresh_token` cookie from another tool on localhost cannot be mistaken for ours. */
export const REFRESH_COOKIE_NAME = 'aasb_refresh';

/** Sent to /auth/signin, /auth/refresh and /auth/logout only. */
export const REFRESH_COOKIE_PATH = '/api/v1/auth';

export function authSettingsFromEnv(env: Env): AuthSettings {
  return {
    jwtSecret: env.JWT_SECRET,
    issuer: env.JWT_ISSUER,
    audience: env.JWT_AUDIENCE,
    accessTtlSeconds: env.ACCESS_TOKEN_TTL_SECONDS,
    refreshTtlDays: env.REFRESH_TOKEN_TTL_DAYS,
    refreshCookieName: REFRESH_COOKIE_NAME,
    refreshCookiePath: REFRESH_COOKIE_PATH,
    secureCookies: env.NODE_ENV === 'production',
    appEncryptionKey: env.APP_ENCRYPTION_KEY,
    webUrl: env.APP_WEB_URL,
    passwordResetTtlMinutes: env.PASSWORD_RESET_TTL_MINUTES,
  };
}
