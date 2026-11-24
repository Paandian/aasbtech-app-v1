import { z } from 'zod';

/**
 * Ids are BIGINT UNSIGNED in MySQL and `bigint` in Prisma. Over JSON they are numbers: the domain's largest id is
 * ~237k and the SRS contract examples use numbers. The repository layer converts at the DTO boundary.
 */
export const IdSchema = z.number().int().positive();
export type Id = z.infer<typeof IdSchema>;

/** UTC instant, ISO 8601 with an explicit offset. */
export const IsoDateTimeSchema = z.iso.datetime({ offset: true });

/** A business date (DOA, DOL, invoice month, closure). No time, no timezone shift. */
export const BusinessDateSchema = z.iso.date();

export const SortSchema = z.string().regex(/^-?[a-z][a-z0-9_]*$/, 'sort is a field name, optionally prefixed with "-"');

/** Offset pagination for admin tables. Unknown filters are rejected by the caller's strictObject. */
export const PageQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  page_size: z.coerce.number().int().min(1).max(100).default(25),
  sort: SortSchema.optional(),
});
export type PageQuery = z.infer<typeof PageQuerySchema>;

export const PageMetaSchema = z.object({
  page: z.number().int().min(1),
  page_size: z.number().int().min(1),
  total: z.number().int().min(0),
});

/** Cursor pagination for feeds that change constantly (events, audit, notifications). */
export const CursorQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(50),
  after: z.string().optional(),
});
export type CursorQuery = z.infer<typeof CursorQuerySchema>;

export const CursorMetaSchema = z.object({
  next_cursor: z.string().nullable(),
});

export function pageOf<T extends z.ZodType>(item: T) {
  return z.object({ data: z.array(item), meta: PageMetaSchema });
}

export function cursorOf<T extends z.ZodType>(item: T) {
  return z.object({ data: z.array(item), meta: CursorMetaSchema });
}
