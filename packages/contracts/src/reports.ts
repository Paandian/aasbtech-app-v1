import { z } from 'zod';

import { BusinessDateSchema, IsoDateTimeSchema } from './common.js';

/**
 * The 17 V3 compliance reports. The codes are stable URLs; the catalogue only advertises the reports implemented in this
 * slice, so a half-built report is never reachable from the menu.
 */
export const REPORT_CODES = [
  'closed-files',
  'ratio-insurer-dept',
  'ratio-branch',
  'outstanding-insurer',
  'outstanding-branch',
  'outstanding-days-insurer',
  'outstanding-days-branch',
  'ratio-calculator-insurer',
  'compliance-table',
  'outstanding-master',
  'closed-by-adjuster-date',
  'closed-by-adjuster-month',
  'closed-by-clerk-date',
  'closed-by-clerk-month',
  'outstanding-by-adjuster-date',
  'received-days-insurer',
  'received-month-insurer',
] as const;
export const ReportCodeSchema = z.enum(REPORT_CODES);
export type ReportCode = z.infer<typeof ReportCodeSchema>;

const QueryIdSchema = z.coerce.number().int().positive().optional();
const MonthSchema = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'month must be YYYY-MM');

/**
 * The shared filter contract from SRS 03.13. A report reads only the fields it needs; validation is common, so an
 * unknown filter is a 400 instead of a silent full scan. The 24-month cap is applied by the service with the current
 * report's own start/end defaults.
 */
export const ReportQuerySchema = z.strictObject({
  month: MonthSchema.optional(),
  date_from: BusinessDateSchema.optional(),
  date_to: BusinessDateSchema.optional(),
  as_of: BusinessDateSchema.optional(),
  department_id: QueryIdSchema,
  classification_id: QueryIdSchema,
  classification_ids: z.string().trim().max(500).optional(),
  branch_id: QueryIdSchema,
  insurer_id: QueryIdSchema,
  insurer_ids: z.string().trim().max(500).optional(),
  adjuster_id: QueryIdSchema,
  clerk_id: QueryIdSchema,
});
export type ReportQuery = z.infer<typeof ReportQuerySchema>;

export const ReportCatalogueItemSchema = z.object({
  code: ReportCodeSchema,
  title: z.string(),
  group: z.string(),
  definition: z.string(),
  formats: z.array(z.literal('xlsx')),
});
export type ReportCatalogueItem = z.infer<typeof ReportCatalogueItemSchema>;

export const ReportCatalogueSchema = z.object({
  data: z.array(ReportCatalogueItemSchema),
});
export type ReportCatalogue = z.infer<typeof ReportCatalogueSchema>;

export const ReportAlignmentSchema = z.enum(['left', 'center', 'right']);
export type ReportAlignment = z.infer<typeof ReportAlignmentSchema>;

export const ReportColumnSchema = z.object({
  key: z.string(),
  label: z.string(),
  align: ReportAlignmentSchema.default('left'),
  /** Summary rows can be rendered bold; the export still uses the V3 styling. */
  emphasis: z.boolean().optional(),
});
export type ReportColumn = z.infer<typeof ReportColumnSchema>;

export const ReportValueSchema = z.union([z.string(), z.number(), z.boolean(), z.null()]);
export type ReportValue = z.infer<typeof ReportValueSchema>;

export const ReportResultSchema = z.object({
  code: ReportCodeSchema,
  title: z.string(),
  subtitle: z.string().nullable(),
  definition: z.string(),
  generated_at: IsoDateTimeSchema,
  columns: z.array(ReportColumnSchema),
  rows: z.array(z.record(z.string(), ReportValueSchema)),
  totals: z.record(z.string(), ReportValueSchema).nullable(),
  total_label: z.string().nullable(),
  grand_total: z.number().nullable(),
  meta: z.object({
    row_count: z.number().int().min(0),
    /** Extra facts such as the resolved department/classification labels, kept out of the table. */
    notes: z.array(z.string()).optional(),
  }),
});
export type ReportResult = z.infer<typeof ReportResultSchema>;
