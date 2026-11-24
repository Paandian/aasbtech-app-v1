import { describe, expect, it } from 'vitest';

import { generatePasswordResetToken, hashPasswordResetToken } from './password-reset-token.js';

describe('password reset tokens', () => {
  it('generates a fresh 256-bit token', () => {
    const first = generatePasswordResetToken();

    expect(first).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(generatePasswordResetToken()).not.toBe(first);
  });

  it('hashes deterministically to a 64-character digest', () => {
    const token = generatePasswordResetToken();
    const hash = hashPasswordResetToken(token);

    expect(hash).toMatch(/^[0-9a-f]{64}$/);
    expect(hashPasswordResetToken(token)).toBe(hash);
    expect(hashPasswordResetToken(generatePasswordResetToken())).not.toBe(hash);
  });
});
