import {
  AdminBranchCreateSchema,
  AdminDocumentTypeCreateSchema,
  AdminHandlerCreateSchema,
  AdminMasterEntitySchema,
  AdminMasterListQuerySchema,
  AdminTatThresholdCreateSchema,
  AdminTatThresholdUpdateSchema,
  tatWindowProblem,
} from '@aasb/contracts';
import { describe, expect, it } from 'vitest';

const TAT = {
  insurer_id: 1,
  file_classification_id: 2,
  alert_days: 10,
  max_days: 20,
  effective_from: '2026-01-01',
};

describe('admin master contracts', () => {
  it('normalises a code and trims a name', () => {
    const parsed = AdminBranchCreateSchema.parse({ code: ' test-hq ', name: ' Test HQ ' });
    expect(parsed).toEqual({ code: 'TEST-HQ', name: 'Test HQ' });
  });

  it('rejects an empty name and a code with spaces', () => {
    expect(() => AdminBranchCreateSchema.parse({ code: 'TEST-HQ', name: ' ' })).toThrow();
    expect(() => AdminBranchCreateSchema.parse({ code: 'TEST HQ', name: 'Test' })).toThrow();
  });

  it('accepts only the nine known entities', () => {
    expect(AdminMasterEntitySchema.safeParse('branch').success).toBe(true);
    expect(AdminMasterEntitySchema.safeParse('tat-threshold').success).toBe(true);
    expect(AdminMasterEntitySchema.safeParse('branches').success).toBe(false);
    expect(AdminMasterEntitySchema.safeParse('settings').success).toBe(false);
  });

  it('rejects unknown list filters', () => {
    expect(AdminMasterListQuerySchema.safeParse({ active: 'true', parent_id: 3 }).success).toBe(true);
    expect(AdminMasterListQuerySchema.safeParse({ password: 'secret' }).success).toBe(false);
  });

  it('validates the TAT window', () => {
    expect(AdminTatThresholdCreateSchema.safeParse(TAT).success).toBe(true);

    const alertTooHigh = AdminTatThresholdCreateSchema.safeParse({ ...TAT, alert_days: 30 });
    expect(alertTooHigh.success).toBe(false);

    const endBeforeStart = AdminTatThresholdCreateSchema.safeParse({
      ...TAT,
      effective_from: '2026-02-01',
      effective_to: '2026-01-01',
    });
    expect(endBeforeStart.success).toBe(false);

    const close = AdminTatThresholdCreateSchema.safeParse({ ...TAT, effective_to: '2026-12-31' });
    expect(close.success).toBe(true);
  });

  it('accepts a status-only TAT patch and still validates values that are present', () => {
    expect(AdminTatThresholdUpdateSchema.parse({ is_active: false })).toEqual({ is_active: false });
    expect(() => AdminTatThresholdUpdateSchema.parse({ alert_days: -1 })).toThrow();
  });

  it('exposes the same window rule as a plain helper', () => {
    expect(
      tatWindowProblem({ alert_days: 10, max_days: 20, effective_from: '2026-01-01', effective_to: null }),
    ).toBeNull();
    expect(
      tatWindowProblem({ alert_days: 30, max_days: 20, effective_from: '2026-01-01', effective_to: null }),
    ).toMatch(/cannot exceed/);
    expect(
      tatWindowProblem({
        alert_days: 10,
        max_days: 20,
        effective_from: '2026-02-01',
        effective_to: '2026-01-01',
      }),
    ).toMatch(/before the start/);
  });

  it('keeps handler email nullable but rejects a malformed address', () => {
    expect(
      AdminHandlerCreateSchema.safeParse({
        insurer_id: 1,
        name: 'Handler',
        email: null,
      }).success,
    ).toBe(true);
    expect(
      AdminHandlerCreateSchema.safeParse({
        insurer_id: 1,
        name: 'Handler',
        email: 'not-an-email',
      }).success,
    ).toBe(false);
  });

  it('normalises document-type codes', () => {
    expect(AdminDocumentTypeCreateSchema.parse({ code: 'inv', name_en: 'Invoice' }).code).toBe('INV');
  });
});
