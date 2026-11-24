import { describe, expect, it } from 'vitest';

import { generateFamilyId, generateRefreshToken, hashRefreshToken } from './refresh-token.js';

describe('refresh tokens', () => {
  it('generates a different 256-bit token every time', () => {
    const first = generateRefreshToken();
    const second = generateRefreshToken();

    expect(first).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(second).not.toBe(first);
  });

  it('hashes deterministically to a 64-character hex digest', () => {
    const token = generateRefreshToken();
    const hash = hashRefreshToken(token);

    expect(hash).toMatch(/^[0-9a-f]{64}$/);
    expect(hashRefreshToken(token)).toBe(hash);
    expect(hashRefreshToken(generateRefreshToken())).not.toBe(hash);
  });

  it('generates a distinct family id per sign-in', () => {
    const family = generateFamilyId();

    expect(family).toMatch(/^[0-9a-f-]{36}$/);
    expect(generateFamilyId()).not.toBe(family);
  });
});
