import { z } from 'zod';

import { IdSchema, IsoDateTimeSchema } from './common.js';

export const DOCUMENT_SECTION_CODES = ['INITIAL', 'ADJUSTER', 'EDITED', 'FINAL'] as const;
export type DocumentSectionCode = (typeof DOCUMENT_SECTION_CODES)[number];
export const DocumentSectionCodeSchema = z.enum(DOCUMENT_SECTION_CODES);

/** Metadata the client sends alongside the multipart file; size and hash are computed by the server. */
export const DocumentUploadRequestSchema = z.strictObject({
  section_code: DocumentSectionCodeSchema,
  document_type_id: IdSchema.optional(),
  /** Optional free-text note carried from V3's Document Remark field. */
  remark: z.string().trim().max(255).optional(),
});
export type DocumentUploadRequest = z.infer<typeof DocumentUploadRequestSchema>;

export const DocumentSchema = z.object({
  id: IdSchema,
  casefile_id: IdSchema,
  section_code: DocumentSectionCodeSchema,
  document_type_id: IdSchema.nullable(),
  /** Display name of the document type (V3 `documents.Type`); null when the type is unknown. */
  document_type_name: z.string().nullable(),
  original_name: z.string(),
  mime_type: z.string().nullable(),
  size_bytes: z.number().int().nonnegative().nullable(),
  sha256: z.string().length(64).nullable(),
  remark: z.string().nullable(),
  uploaded_by: IdSchema.nullable(),
  uploaded_at: IsoDateTimeSchema,
  /**
   * False for the 45 V3 rows whose file was never on the volume (decision 28): the metadata is migrated, the bytes are
   * not. The UI shows "file unavailable" instead of offering a download that cannot work.
   */
  has_file: z.boolean(),
});
export type Document = z.infer<typeof DocumentSchema>;
