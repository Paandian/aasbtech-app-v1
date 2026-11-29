import {
  AdminEmailTestSchema,
  AdminJobListQuerySchema,
  AdminSessionListQuerySchema,
  AdminSettingsUpdateSchema,
} from '@aasb/contracts';
import { describe, expect, it } from 'vitest';

describe('admin system contracts', () => {
  it('accepts a partial typed settings patch', () => {
    expect(
      AdminSettingsUpdateSchema.parse({
        'maintenance.enabled': true,
        'maintenance.message': 'Upgrade',
        'maintenance.starts_at': '2026-11-27T10:00:00.000Z',
        'maintenance.ends_at': '2026-11-27T12:00:00.000Z',
        'claims.manager_review_days': 3,
        'claims.payroll_review_days': 4,
        'notifications.enabled': false,
        'jobs.merimen.enabled': false,
        'jobs.tat_alerts.enabled': true,
      }),
    ).toMatchObject({ 'maintenance.enabled': true });
  });

  it('rejects unknown keys and an empty patch', () => {
    expect(() => AdminSettingsUpdateSchema.parse({ 'email.smtp_password': 'secret' })).toThrow();
    expect(() => AdminSettingsUpdateSchema.parse({})).toThrow();
  });

  it('rejects a maintenance window that ends before it starts', () => {
    expect(() =>
      AdminSettingsUpdateSchema.parse({
        'maintenance.starts_at': '2026-11-27T12:00:00.000Z',
        'maintenance.ends_at': '2026-11-27T10:00:00.000Z',
      }),
    ).toThrow(/end after it starts/);
  });

  it('validates the test recipient and test email', () => {
    expect(AdminSettingsUpdateSchema.safeParse({ 'email.test_recipient': '' }).success).toBe(true);
    expect(AdminSettingsUpdateSchema.safeParse({ 'email.test_recipient': 'ops@example.test' }).success).toBe(true);
    expect(AdminSettingsUpdateSchema.safeParse({ 'email.test_recipient': 'not-an-email' }).success).toBe(false);
    expect(AdminEmailTestSchema.safeParse({ to: 'ops@example.test' }).success).toBe(true);
    expect(AdminEmailTestSchema.safeParse({ to: 'nope' }).success).toBe(false);
  });

  it('bounds the claim review days', () => {
    expect(AdminSettingsUpdateSchema.safeParse({ 'claims.manager_review_days': 0 }).success).toBe(true);
    expect(AdminSettingsUpdateSchema.safeParse({ 'claims.manager_review_days': 60 }).success).toBe(true);
    expect(AdminSettingsUpdateSchema.safeParse({ 'claims.manager_review_days': 61 }).success).toBe(false);
    expect(AdminSettingsUpdateSchema.safeParse({ 'claims.payroll_review_days': -1 }).success).toBe(false);
  });

  it('parses job and session list filters strictly', () => {
    expect(AdminJobListQuerySchema.parse({ status: 'FAILED', page: '2' })).toMatchObject({
      status: 'FAILED',
      page: 2,
    });
    expect(() => AdminJobListQuerySchema.parse({ password: 'secret' })).toThrow();
    expect(AdminSessionListQuerySchema.parse({ q: 'admin' })).toMatchObject({ q: 'admin' });
  });
});
