import { createHash, randomBytes } from 'node:crypto';

/** 256 random bits, base64url so it survives a query string. */
export function generatePasswordResetToken(): string {
  return randomBytes(32).toString('base64url');
}

/** Only the hash is stored: a database reader cannot mint a working link. */
export function hashPasswordResetToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}
