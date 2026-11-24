import { describe, expect, it } from 'vitest';

import { createSecretBox, encryptionKeyFromBase64 } from './secret-box.js';

const key = Buffer.alloc(32, 9).toString('base64');

describe('secret box', () => {
  it('round-trips a value for the same context', () => {
    const box = createSecretBox(key);
    const sealed = box.seal('JBSWY3DPEHPK3PXP', 'mfa:7');

    expect(sealed.startsWith('v1.')).toBe(true);
    expect(box.open(sealed, 'mfa:7')).toBe('JBSWY3DPEHPK3PXP');
  });

  it('uses a fresh IV, so the same plaintext seals differently', () => {
    const box = createSecretBox(key);

    expect(box.seal('value', 'mfa:7')).not.toBe(box.seal('value', 'mfa:7'));
  });

  it('refuses a different context or a tampered value', () => {
    const box = createSecretBox(key);
    const sealed = box.seal('secret', 'mfa:7');

    expect(() => box.open(sealed, 'mfa:8')).toThrow();

    const parts = sealed.split('.');
    const tag = parts[2] ?? '';
    // Flip the first tag character: changing the last one can leave the decoded bytes identical (base64url padding).
    const flipped = `${tag.charAt(0) === 'A' ? 'B' : 'A'}${tag.slice(1)}`;
    const tampered = [parts[0], parts[1], flipped, parts[3]].join('.');
    expect(() => box.open(tampered, 'mfa:7')).toThrow();
  });

  it('requires a 32-byte key and a known version', () => {
    expect(() => encryptionKeyFromBase64(Buffer.alloc(16).toString('base64'))).toThrow(/32 bytes/);
    expect(() => createSecretBox(key).open('v2.a.b.c', 'x')).toThrow(/unsupported/);
  });
});
