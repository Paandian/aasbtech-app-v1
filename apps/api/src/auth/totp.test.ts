import { describe, expect, it } from 'vitest';

import { createTotpSecret, totpCode, totpUri, verifyTotp } from './totp.js';

describe('totp', () => {
  it('accepts the current code and rejects another six digits', async () => {
    const secret = createTotpSecret();
    const epoch = 1_800_000_000;
    const code = await totpCode(secret, epoch);
    const wrong = code === '000000' ? '111111' : '000000';

    await expect(verifyTotp(secret, code, epoch)).resolves.toBe(true);
    await expect(verifyTotp(secret, wrong, epoch)).resolves.toBe(false);
  });

  it('accepts the step either side of the clock', async () => {
    const secret = createTotpSecret();
    const epoch = 1_800_000_000;

    await expect(verifyTotp(secret, await totpCode(secret, epoch - 30), epoch)).resolves.toBe(true);
    await expect(verifyTotp(secret, await totpCode(secret, epoch + 30), epoch)).resolves.toBe(true);
    await expect(verifyTotp(secret, await totpCode(secret, epoch - 90), epoch)).resolves.toBe(false);
  });

  it('builds a URI an authenticator app can consume', () => {
    const secret = createTotpSecret();
    const uri = totpUri(secret, 'admin@aasb.local');

    expect(uri).toMatch(/^otpauth:\/\/totp\//);
    expect(uri).toContain(`secret=${secret}`);
    expect(uri).toContain('issuer=AASB');
  });
});
