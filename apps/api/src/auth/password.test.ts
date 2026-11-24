import { hash as bcryptHash } from 'bcryptjs';
import { describe, expect, it } from 'vitest';

import { dummyPasswordCheck, hashPassword, PASSWORD_COST, verifyPassword } from './password.js';

describe('password hashing', () => {
  it('hashes at the configured cost and verifies only the right password', async () => {
    const hash = await hashPassword('correct horse battery staple');

    expect(PASSWORD_COST).toBe(10);
    expect(hash).toMatch(/^\$2[aby]\$10\$/);
    await expect(verifyPassword('correct horse battery staple', hash)).resolves.toBe(true);
    await expect(verifyPassword('wrong', hash)).resolves.toBe(false);
  });

  it('verifies a cost-8 hash created by V3, so migrated users keep their passwords', async () => {
    // bcrypt stores the cost inside the hash; the ETL copies the string verbatim.
    const legacy = await bcryptHash('legacy-password', 8);

    expect(legacy).toMatch(/^\$2[aby]\$08\$/);
    await expect(verifyPassword('legacy-password', legacy)).resolves.toBe(true);
  });

  it('verifies the $2a$ variant V3 actually stores', async () => {
    const legacy = (await bcryptHash('legacy-password', 8)).replace('$2b$', '$2a$');

    expect(legacy).toMatch(/^\$2a\$08\$/);
    await expect(verifyPassword('legacy-password', legacy)).resolves.toBe(true);
  });

  it('spends time on an unknown account without revealing anything', async () => {
    await expect(dummyPasswordCheck('anything')).resolves.toBeUndefined();
  });
});
