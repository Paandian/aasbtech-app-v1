import { compare, hash } from 'bcryptjs';

/**
 * Cost 10 for new hashes. V3 created its hashes with bcryptjs at cost 8 and the ETL copies them verbatim, so migrated
 * users keep their passwords: bcrypt stores the cost inside the hash, and `compare` reads it from there.
 */
export const PASSWORD_COST = 10;

/**
 * Compared when the email is unknown, so a missing account costs the same as a wrong password. The hash is of random
 * bytes that nothing else knows, so it can never match a supplied password.
 */
const DUMMY_HASH = '$2b$10$VN7m65Tollw./SqlmGT4keio/J5KKbhtfPRbfUyODI3y0w7ZYYBOm';

export function hashPassword(plain: string): Promise<string> {
  return hash(plain, PASSWORD_COST);
}

export function verifyPassword(plain: string, passwordHash: string): Promise<boolean> {
  return compare(plain, passwordHash);
}

/** Spends the same time as a real check without revealing whether the account exists. */
export async function dummyPasswordCheck(plain: string): Promise<void> {
  await compare(plain, DUMMY_HASH);
}
