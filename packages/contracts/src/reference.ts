import { z } from 'zod';

import { IdSchema } from './common.js';

/** A person the caller may assign a file to. Deliberately small: this is a picker, not the user-admin record. */
export const AssigneeSchema = z.object({
  id: IdSchema,
  username: z.string(),
  full_name: z.string(),
});
export type Assignee = z.infer<typeof AssigneeSchema>;

/** A branch in the assign-branch dialog. */
export const BranchRefSchema = z.object({
  id: IdSchema,
  code: z.string(),
  name: z.string(),
});
export type BranchRef = z.infer<typeof BranchRefSchema>;

/** A document type in the upload dialog. */
export const DocumentTypeRefSchema = z.object({
  id: IdSchema,
  code: z.string(),
  name_en: z.string(),
});
export type DocumentTypeRef = z.infer<typeof DocumentTypeRefSchema>;

const CodedRefSchema = z.object({ id: IdSchema, code: z.string(), name: z.string() });

/** The small lookups the edit and assign dialogs need, in one round trip. */
export const MasterReferenceSchema = z.object({
  branches: z.array(BranchRefSchema),
  departments: z.array(CodedRefSchema),
  classifications: z.array(
    z.object({
      id: IdSchema,
      department_id: IdSchema,
      code: z.string(),
      description: z.string().nullable(),
    }),
  ),
  insurers: z.array(z.object({ id: IdSchema, name: z.string() })),
  handlers: z.array(z.object({ id: IdSchema, insurer_id: IdSchema, name: z.string() })),
  states: z.array(z.object({ id: IdSchema, name: z.string() })),
  districts: z.array(z.object({ id: IdSchema, state_id: IdSchema, name: z.string() })),
});
export type MasterReference = z.infer<typeof MasterReferenceSchema>;
