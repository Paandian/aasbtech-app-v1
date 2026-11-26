import { z } from 'zod';

import { BusinessDateSchema, IdSchema, IsoDateTimeSchema, PageMetaSchema } from './common.js';

/**
 * Admin master data (ADM-2). One router and one screen cover the nine reference tables; this module is the single
 * vocabulary for both.
 *
 * Codes are normalised to upper case and unique within their scope (tenant, or parent + code for classifications and
 * districts). Deactivation is `is_active: false`; there is no delete path. TAT rows are closed through `effective_to`.
 */

export const ADMIN_MASTER_ENTITIES = [
  'branch',
  'department',
  'classification',
  'state',
  'district',
  'insurer',
  'handler',
  'tat-threshold',
  'document-type',
] as const;

export const AdminMasterEntitySchema = z.enum(ADMIN_MASTER_ENTITIES);
export type AdminMasterEntity = z.infer<typeof AdminMasterEntitySchema>;

const CodeSchema = z
  .string()
  .trim()
  .min(1)
  .max(40)
  .regex(/^[A-Za-z0-9._-]+$/, 'Use letters, numbers, dots, underscores or hyphens')
  .transform((value) => value.toUpperCase());

const Name = (max: number) => z.string().trim().min(1).max(max);
const NullableText = (max: number) => z.string().trim().max(max).nullable();

/** Query strings only; the service maps `parent_id` to the entity's own parent column. */
export const AdminMasterListQuerySchema = z.strictObject({
  page: z.coerce.number().int().min(1).default(1),
  page_size: z.coerce.number().int().min(1).max(100).default(25),
  sort: z
    .string()
    .regex(/^-?[a-z][a-z0-9_]*$/)
    .optional(),
  q: z.string().trim().max(120).optional(),
  active: z.enum(['true', 'false']).optional(),
  parent_id: z.coerce.number().int().positive().optional(),
});

export type AdminMasterListQuery = z.infer<typeof AdminMasterListQuerySchema>;

/** Usage is display-only. It tells an administrator what a row is already holding before they deactivate it. */
export const AdminMasterUsageSchema = z.object({
  label: z.string(),
  count: z.number().int().min(0),
});

export type AdminMasterUsage = z.infer<typeof AdminMasterUsageSchema>;

export const AdminMasterRowSchema = z.object({
  entity: AdminMasterEntitySchema,
  id: IdSchema,
  /** Handlers and TAT rows have no code; the UI falls back to the name. */
  code: z.string().nullable(),
  name: z.string(),
  /** Department, state, insurer or classification, depending on the entity. */
  parent: z.string().nullable(),
  /** Description, former name, local-language name or the TAT window. */
  secondary: z.string().nullable(),
  is_active: z.boolean(),
  usage: z.array(AdminMasterUsageSchema),
  updated_at: IsoDateTimeSchema,
});

export type AdminMasterRow = z.infer<typeof AdminMasterRowSchema>;

export const AdminMasterPageSchema = z.object({
  data: z.array(AdminMasterRowSchema),
  meta: PageMetaSchema,
});

export type AdminMasterPage = z.infer<typeof AdminMasterPageSchema>;

/**
 * The edit payload. It is deliberately flat: one generic dialog reads these fields by key, while the per-entity update
 * schema still validates the actual shape on the way in.
 */
export const AdminMasterDetailSchema = z.object({
  id: IdSchema,
  entity: AdminMasterEntitySchema,
  code: z.string().nullable(),
  name: z.string(),
  is_active: z.boolean(),
  description: z.string().nullable(),
  former_name: z.string().nullable(),
  address_line_1: z.string().nullable(),
  address_line_2: z.string().nullable(),
  address_line_3: z.string().nullable(),
  office_phone: z.string().nullable(),
  mobile: z.string().nullable(),
  email: z.string().nullable(),
  name_en: z.string().nullable(),
  name_ms: z.string().nullable(),
  department_id: IdSchema.nullable(),
  state_id: IdSchema.nullable(),
  insurer_id: IdSchema.nullable(),
  file_classification_id: IdSchema.nullable(),
  alert_days: z.number().int().min(0).nullable(),
  max_days: z.number().int().min(0).nullable(),
  effective_from: BusinessDateSchema.nullable(),
  effective_to: BusinessDateSchema.nullable(),
  created_at: IsoDateTimeSchema,
  updated_at: IsoDateTimeSchema,
});

export type AdminMasterDetail = z.infer<typeof AdminMasterDetailSchema>;

/** The select options the generic dialog needs. Rows are returned whether active or not so an edit can show its parent. */
export const AdminMasterReferenceSchema = z.object({
  departments: z.array(z.object({ id: IdSchema, code: z.string(), name: z.string(), is_active: z.boolean() })),
  states: z.array(z.object({ id: IdSchema, code: z.string(), name: z.string(), is_active: z.boolean() })),
  insurers: z.array(z.object({ id: IdSchema, code: z.string(), name: z.string(), is_active: z.boolean() })),
  classifications: z.array(
    z.object({
      id: IdSchema,
      department_id: IdSchema,
      code: z.string(),
      description: z.string().nullable(),
      is_active: z.boolean(),
    }),
  ),
});

export type AdminMasterReference = z.infer<typeof AdminMasterReferenceSchema>;

/* Create and update inputs ------------------------------------------------------------------------------------- */

const nonEmptyPatch = (value: object): boolean => Object.keys(value).length > 0;

export const AdminBranchCreateSchema = z.strictObject({ code: CodeSchema, name: Name(120) });
export const AdminBranchUpdateSchema = z
  .strictObject({ code: CodeSchema.optional(), name: Name(120).optional(), is_active: z.boolean().optional() })
  .refine(nonEmptyPatch, 'At least one field is required');

export const AdminDepartmentCreateSchema = z.strictObject({
  code: CodeSchema,
  name: Name(120),
  description: NullableText(255).optional(),
});
export const AdminDepartmentUpdateSchema = z
  .strictObject({
    code: CodeSchema.optional(),
    name: Name(120).optional(),
    description: NullableText(255).optional(),
    is_active: z.boolean().optional(),
  })
  .refine(nonEmptyPatch, 'At least one field is required');

export const AdminClassificationCreateSchema = z.strictObject({
  department_id: IdSchema,
  code: CodeSchema,
  description: NullableText(120).optional(),
});
export const AdminClassificationUpdateSchema = z
  .strictObject({
    department_id: IdSchema.optional(),
    code: CodeSchema.optional(),
    description: NullableText(120).optional(),
    is_active: z.boolean().optional(),
  })
  .refine(nonEmptyPatch, 'At least one field is required');

export const AdminStateCreateSchema = z.strictObject({ code: CodeSchema, name: Name(120) });
export const AdminStateUpdateSchema = z
  .strictObject({ code: CodeSchema.optional(), name: Name(120).optional(), is_active: z.boolean().optional() })
  .refine(nonEmptyPatch, 'At least one field is required');

export const AdminDistrictCreateSchema = z.strictObject({ state_id: IdSchema, code: CodeSchema, name: Name(120) });
export const AdminDistrictUpdateSchema = z
  .strictObject({
    state_id: IdSchema.optional(),
    code: CodeSchema.optional(),
    name: Name(120).optional(),
    is_active: z.boolean().optional(),
  })
  .refine(nonEmptyPatch, 'At least one field is required');

export const AdminInsurerCreateSchema = z.strictObject({
  code: CodeSchema,
  name: Name(160),
  former_name: NullableText(160).optional(),
  address_line_1: NullableText(160).optional(),
  address_line_2: NullableText(160).optional(),
  address_line_3: NullableText(160).optional(),
});
export const AdminInsurerUpdateSchema = z
  .strictObject({
    code: CodeSchema.optional(),
    name: Name(160).optional(),
    former_name: NullableText(160).optional(),
    address_line_1: NullableText(160).optional(),
    address_line_2: NullableText(160).optional(),
    address_line_3: NullableText(160).optional(),
    is_active: z.boolean().optional(),
  })
  .refine(nonEmptyPatch, 'At least one field is required');

export const AdminHandlerCreateSchema = z.strictObject({
  insurer_id: IdSchema,
  department_id: IdSchema.nullable().optional(),
  name: Name(160),
  office_phone: NullableText(40).optional(),
  mobile: NullableText(40).optional(),
  email: z.email().max(160).nullable().optional(),
});
export const AdminHandlerUpdateSchema = z
  .strictObject({
    insurer_id: IdSchema.optional(),
    department_id: IdSchema.nullable().optional(),
    name: Name(160).optional(),
    office_phone: NullableText(40).optional(),
    mobile: NullableText(40).optional(),
    email: z.email().max(160).nullable().optional(),
    is_active: z.boolean().optional(),
  })
  .refine(nonEmptyPatch, 'At least one field is required');

export const AdminDocumentTypeCreateSchema = z.strictObject({
  code: CodeSchema,
  name_en: Name(120),
  name_ms: NullableText(120).optional(),
});
export const AdminDocumentTypeUpdateSchema = z
  .strictObject({
    code: CodeSchema.optional(),
    name_en: Name(120).optional(),
    name_ms: NullableText(120).optional(),
    is_active: z.boolean().optional(),
  })
  .refine(nonEmptyPatch, 'At least one field is required');

const TatThresholdFields = {
  insurer_id: IdSchema,
  file_classification_id: IdSchema,
  alert_days: z.number().int().min(0).max(3650),
  max_days: z.number().int().min(0).max(3650),
  effective_from: BusinessDateSchema,
  effective_to: BusinessDateSchema.nullable().optional(),
};

function assertTatWindow(
  value: {
    alert_days: number;
    max_days: number;
    effective_from: string;
    effective_to?: string | null | undefined;
  },
  context: z.RefinementCtx,
): void {
  if (value.alert_days > value.max_days) {
    context.addIssue({ code: 'custom', path: ['alert_days'], message: 'Alert days cannot exceed maximum days' });
  }
  if (value.effective_to && value.effective_to < value.effective_from) {
    context.addIssue({
      code: 'custom',
      path: ['effective_to'],
      message: 'The end date cannot be before the start date',
    });
  }
}

export const AdminTatThresholdCreateSchema = z
  .strictObject(TatThresholdFields)
  .superRefine((value, context) => assertTatWindow(value, context));

export const AdminTatThresholdUpdateSchema = z
  .strictObject({
    insurer_id: IdSchema.optional(),
    file_classification_id: IdSchema.optional(),
    alert_days: z.number().int().min(0).max(3650).optional(),
    max_days: z.number().int().min(0).max(3650).optional(),
    effective_from: BusinessDateSchema.optional(),
    effective_to: BusinessDateSchema.nullable().optional(),
    /** Closing a threshold sets `effective_to`; reopening clears it. Both are checked for overlap by the service. */
    is_active: z.boolean().optional(),
  })
  .refine(nonEmptyPatch, 'At least one field is required');

export type AdminTatWindow = {
  alert_days: number;
  max_days: number;
  effective_from: string;
  effective_to: string | null;
};

/** Shared by the service tests and the UI validation. Returns a message, or null when the window is valid. */
export function tatWindowProblem(value: AdminTatWindow): string | null {
  if (value.alert_days > value.max_days) return 'Alert days cannot exceed maximum days';
  if (value.effective_to !== null && value.effective_to < value.effective_from) {
    return 'The end date cannot be before the start date';
  }
  return null;
}

export const ADMIN_MASTER_CREATE_SCHEMAS = {
  branch: AdminBranchCreateSchema,
  department: AdminDepartmentCreateSchema,
  classification: AdminClassificationCreateSchema,
  state: AdminStateCreateSchema,
  district: AdminDistrictCreateSchema,
  insurer: AdminInsurerCreateSchema,
  handler: AdminHandlerCreateSchema,
  'tat-threshold': AdminTatThresholdCreateSchema,
  'document-type': AdminDocumentTypeCreateSchema,
} satisfies Record<AdminMasterEntity, z.ZodType>;

export const ADMIN_MASTER_UPDATE_SCHEMAS = {
  branch: AdminBranchUpdateSchema,
  department: AdminDepartmentUpdateSchema,
  classification: AdminClassificationUpdateSchema,
  state: AdminStateUpdateSchema,
  district: AdminDistrictUpdateSchema,
  insurer: AdminInsurerUpdateSchema,
  handler: AdminHandlerUpdateSchema,
  'tat-threshold': AdminTatThresholdUpdateSchema,
  'document-type': AdminDocumentTypeUpdateSchema,
} satisfies Record<AdminMasterEntity, z.ZodType>;

export type AdminMasterCreateInput = z.infer<(typeof ADMIN_MASTER_CREATE_SCHEMAS)[AdminMasterEntity]>;
export type AdminMasterUpdateInput = z.infer<(typeof ADMIN_MASTER_UPDATE_SCHEMAS)[AdminMasterEntity]>;
