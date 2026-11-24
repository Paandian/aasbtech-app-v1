import { createHash, randomBytes, randomUUID } from 'node:crypto';

/** 256 bits of entropy; base64url so it survives a cookie header unchanged. */
const REFRESH_TOKEN_BYTES = 32;

export function generateRefreshToken(): string {
  return randomBytes(REFRESH_TOKEN_BYTES).toString('base64url');
}

/**
 * Only the hash is stored, so a database dump does not contain live sessions. SHA-256 is enough here: the input is
 * already 256 random bits, unlike a password, so there is nothing to brute-force.
 */
export function hashRefreshToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

/** One id per sign-in; every rotation keeps it, and reuse revokes every row that carries it. */
export function generateFamilyId(): string {
  return randomUUID();
}
