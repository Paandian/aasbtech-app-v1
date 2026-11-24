import { describe, expect, it } from 'vitest';

import { loadEnv } from './config.js';

const base = {
  DATABASE_URL: 'mysql://root@127.0.0.1:3306/aasbtech_app_v1',
  JWT_SECRET: 'unit-test-secret-value-that-is-at-least-32-characters',
  APP_ENCRYPTION_KEY: Buffer.alloc(32, 1).toString('base64'),
};

describe('environment', () => {
  it('defaults mail to the log transport', () => {
    const env = loadEnv(base);

    expect(env.MAIL_TRANSPORT).toBe('log');
    expect(env.SMTP_PORT).toBe(587);
    expect(env.SMTP_SECURE).toBe(false);
  });

  it('requires a host and a from address when SMTP is selected', () => {
    expect(() => loadEnv({ ...base, MAIL_TRANSPORT: 'smtp' })).toThrow(/SMTP_HOST/);
    expect(() => loadEnv({ ...base, MAIL_TRANSPORT: 'smtp', SMTP_HOST: 'smtp.example.com' })).toThrow(/SMTP_FROM/);
  });

  it('parses the secure flag and accepts a complete SMTP block', () => {
    const env = loadEnv({
      ...base,
      MAIL_TRANSPORT: 'smtp',
      SMTP_HOST: 'smtp.example.com',
      SMTP_FROM: 'AASB Online <no-reply@example.com>',
      SMTP_SECURE: 'true',
    });

    expect(env.SMTP_SECURE).toBe(true);
  });

  it('requires smtp in production, so reset tokens never reach the log', () => {
    expect(() => loadEnv({ ...base, NODE_ENV: 'production' })).toThrow(/MAIL_TRANSPORT must be smtp/);
  });

  it('rejects a short JWT secret and a wrong-length encryption key', () => {
    expect(() => loadEnv({ ...base, JWT_SECRET: 'short' })).toThrow(/JWT_SECRET/);
    expect(() => loadEnv({ ...base, APP_ENCRYPTION_KEY: 'not-a-key' })).toThrow(/APP_ENCRYPTION_KEY/);
  });
});
