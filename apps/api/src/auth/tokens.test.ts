import { describe, expect, it } from 'vitest';

import { createTokenService } from './tokens.js';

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

describe('access tokens', () => {
  it('round-trips the user id', async () => {
    const tokens = createTokenService(settings);
    const { token, expiresIn } = await tokens.signAccessToken(42n);

    expect(expiresIn).toBe(900);
    await expect(tokens.verifyAccessToken(token)).resolves.toEqual({ user_id: 42n });
  });

  it('rejects a token signed with a different secret', async () => {
    const other = createTokenService({ ...settings, jwtSecret: 'a-different-secret-that-is-also-32-characters' });
    const { token } = await other.signAccessToken(42n);

    await expect(createTokenService(settings).verifyAccessToken(token)).resolves.toBeNull();
  });

  it('rejects a token for another issuer', async () => {
    const other = createTokenService({ ...settings, issuer: 'someone-else' });
    const { token } = await other.signAccessToken(42n);

    await expect(createTokenService(settings).verifyAccessToken(token)).resolves.toBeNull();
  });

  it('rejects tampering', async () => {
    const tokens = createTokenService(settings);
    const { token } = await tokens.signAccessToken(42n);

    await expect(tokens.verifyAccessToken(`${token.slice(0, -2)}xx`)).resolves.toBeNull();
  });

  it('reports expiry separately from an invalid token', async () => {
    let clock = new Date('2026-01-01T00:00:00Z');
    const tokens = createTokenService(settings, () => clock);
    const { token } = await tokens.signAccessToken(42n);

    clock = new Date('2026-01-01T00:20:00Z');
    await expect(tokens.verifyAccessToken(token)).resolves.toEqual({ expired: true });
    await expect(tokens.verifyAccessToken('not-a-token')).resolves.toBeNull();
  });
});
