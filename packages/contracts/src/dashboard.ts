import { z } from 'zod';

import { MoneySchema } from './casefile.js';
import { IdSchema, IsoDateTimeSchema } from './common.js';

/** The Director dashboard is a read-only, tenant-wide macro scorecard. Every metric has a definition. */
export const DirectorPulseSchema = z.object({
  active_files: z.number().int().min(0),
  new_this_month: z.number().int().min(0),
  closed_this_month: z.number().int().min(0),
  average_open_days: z.number().nullable(),
  average_days_to_close: z.number().nullable(),
  tat_alert: z.number().int().min(0),
  tat_overdue: z.number().int().min(0),
  tat_compliance_pct: z.number().nullable(),
});
export type DirectorPulse = z.infer<typeof DirectorPulseSchema>;

export const DirectorBranchRowSchema = z.object({
  id: IdSchema,
  code: z.string(),
  name: z.string(),
  active: z.number().int().min(0),
  closed_mtd: z.number().int().min(0),
  average_days_to_close: z.number().nullable(),
  tat_compliance_pct: z.number().nullable(),
  tat_overdue: z.number().int().min(0),
});
export type DirectorBranchRow = z.infer<typeof DirectorBranchRowSchema>;

export const DirectorDepartmentRowSchema = z.object({
  id: IdSchema,
  code: z.string(),
  name: z.string(),
  active: z.number().int().min(0),
  overdue: z.number().int().min(0),
  invoiced_mtd: MoneySchema,
});
export type DirectorDepartmentRow = z.infer<typeof DirectorDepartmentRowSchema>;

export const DirectorInsurerRowSchema = z.object({
  id: IdSchema,
  name: z.string(),
  active: z.number().int().min(0),
  closed_mtd: z.number().int().min(0),
  average_days_to_close: z.number().nullable(),
  tat_compliance_pct: z.number().nullable(),
  tat_overdue: z.number().int().min(0),
});
export type DirectorInsurerRow = z.infer<typeof DirectorInsurerRowSchema>;

export const DirectorTrendPointSchema = z.object({
  month: z.string(),
  received: z.number().int().min(0),
  closed: z.number().int().min(0),
  invoiced: MoneySchema,
});
export type DirectorTrendPoint = z.infer<typeof DirectorTrendPointSchema>;

export const DirectorDashboardSchema = z.object({
  generated_at: IsoDateTimeSchema,
  definitions: z.record(z.string(), z.string()),
  pulse: DirectorPulseSchema,
  invoiced_mtd: MoneySchema,
  invoiced_ytd: MoneySchema,
  branches: z.array(DirectorBranchRowSchema),
  departments: z.array(DirectorDepartmentRowSchema),
  insurers: z.array(DirectorInsurerRowSchema),
  trend: z.array(DirectorTrendPointSchema),
});
export type DirectorDashboard = z.infer<typeof DirectorDashboardSchema>;
