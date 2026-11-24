import type { AuthSettings } from './settings.js';
import type { CookieOptions } from 'express';

/**
 * Minimal cookie-header reader. Express parses cookies only with extra middleware, and one cookie name does not
 * justify a dependency.
 */
export function readCookie(cookieHeader: string | undefined, name: string): string | null {
  if (!cookieHeader) return null;

  for (const part of cookieHeader.split(';')) {
    const separator = part.indexOf('=');
    if (separator < 0) continue;
    if (part.slice(0, separator).trim() !== name) continue;

    const value = part.slice(separator + 1).trim();
    if (value.length === 0) return null;
    try {
      return decodeURIComponent(value);
    } catch {
      return null;
    }
  }

  return null;
}

export function refreshCookieOptions(settings: AuthSettings): CookieOptions {
  return {
    httpOnly: true,
    sameSite: 'lax',
    secure: settings.secureCookies,
    path: settings.refreshCookiePath,
    maxAge: settings.refreshTtlDays * 24 * 60 * 60 * 1000,
  };
}

/** Same attributes, minus maxAge, or the browser keeps the old cookie. */
export function clearRefreshCookieOptions(settings: AuthSettings): CookieOptions {
  return {
    httpOnly: true,
    sameSite: 'lax',
    secure: settings.secureCookies,
    path: settings.refreshCookiePath,
  };
}
