import { z } from 'zod';

/** Stable error codes from srs/to-be/02. A client branches on the code, never on the message. */
export const ERROR_CODES = [
  'INVALID_REQUEST',
  'VALIDATION_FAILED',
  'UNAUTHENTICATED',
  'TOKEN_EXPIRED',
  'FORBIDDEN',
  'INVALID_CREDENTIALS',
  'MFA_REQUIRED',
  'NOT_FOUND',
  'CONFLICT',
  'STALE_VERSION',
  'INVALID_TRANSITION',
  'DUPLICATE',
  'BUSINESS_RULE_VIOLATION',
  'DOCUMENT_FILE_MISSING',
  'RATE_LIMITED',
  'MAINTENANCE',
  'INTERNAL',
] as const;

export type ErrorCode = (typeof ERROR_CODES)[number];
export const ErrorCodeSchema = z.enum(ERROR_CODES);

export const HTTP_STATUS_BY_ERROR = {
  INVALID_REQUEST: 400,
  VALIDATION_FAILED: 400,
  UNAUTHENTICATED: 401,
  TOKEN_EXPIRED: 401,
  FORBIDDEN: 403,
  INVALID_CREDENTIALS: 403,
  MFA_REQUIRED: 401,
  NOT_FOUND: 404,
  CONFLICT: 409,
  STALE_VERSION: 409,
  INVALID_TRANSITION: 409,
  DUPLICATE: 409,
  BUSINESS_RULE_VIOLATION: 422,
  /** The document row exists but the bytes are not on this server (broken link, or a dev machine without the volume). */
  DOCUMENT_FILE_MISSING: 410,
  RATE_LIMITED: 429,
  MAINTENANCE: 503,
  INTERNAL: 500,
} as const satisfies Record<ErrorCode, number>;

export const ErrorDetailSchema = z.object({
  field: z.string().optional(),
  issue: z.string(),
});

export const ErrorBodySchema = z.object({
  code: ErrorCodeSchema,
  message: z.string(),
  details: z.array(ErrorDetailSchema).optional(),
});

export const ErrorEnvelopeSchema = z.object({
  error: ErrorBodySchema,
  request_id: z.string(),
});

export type ErrorDetail = z.infer<typeof ErrorDetailSchema>;
export type ErrorBody = z.infer<typeof ErrorBodySchema>;
export type ErrorEnvelope = z.infer<typeof ErrorEnvelopeSchema>;
