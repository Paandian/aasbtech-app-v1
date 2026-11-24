import { createHash, randomBytes } from 'node:crypto';

/** Base32 without 0/1, so a code is easy to read off paper and type. */
const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const GROUP_SIZE = 5;
const GROUPS = 2;
export const RECOVERY_CODE_COUNT = 10;

function randomCode(): string {
  const bytes = randomBytes(GROUP_SIZE * GROUPS);
  let code = '';

  for (let index = 0; index < bytes.length; index += 1) {
    // 256 is a multiple of 32, so the modulo adds no bias.
    if (index > 0 && index % GROUP_SIZE === 0) code += '-';
    code += ALPHABET.charAt((bytes[index] ?? 0) % ALPHABET.length);
  }

  return code;
}

export function generateRecoveryCodes(count = RECOVERY_CODE_COUNT): string[] {
  return Array.from({ length: count }, randomCode);
}

/** Users may type spaces or lower case; hashing normalises both away. */
export function normalizeRecoveryCode(code: string): string {
  return code.toUpperCase().replace(/[^A-Z0-9]/g, '');
}

export function hashRecoveryCode(code: string): string {
  return createHash('sha256').update(normalizeRecoveryCode(code)).digest('hex');
}
