import { ZodError } from 'zod';

import { env } from '../config.js';
import { logger } from '../logger.js';

import { AppError } from './errors.js';

import type { ErrorCode, ErrorDetail, ErrorEnvelope } from '@aasb/contracts';
import type { ErrorRequestHandler, RequestHandler } from 'express';

function envelope(code: ErrorCode, message: string, requestId: string, details?: ErrorDetail[]): ErrorEnvelope {
  return { error: details ? { code, message, details } : { code, message }, request_id: requestId };
}

/** Nothing reaches the client without a shape the contracts describe. */
export const notFoundHandler: RequestHandler = (req, res) => {
  res.status(404).json(envelope('NOT_FOUND', `No route for ${req.method} ${req.path}`, req.requestId));
};

export const errorHandler: ErrorRequestHandler = (error, req, res, _next) => {
  if (error instanceof AppError) {
    res.status(error.status).json(envelope(error.code, error.message, req.requestId, error.details));
    return;
  }

  if (error instanceof ZodError) {
    const details = error.issues.map((issue) => ({
      field: issue.path.map(String).join('.') || undefined,
      issue: issue.message,
    }));
    res.status(400).json(envelope('VALIDATION_FAILED', 'The request did not validate', req.requestId, details));
    return;
  }

  // Body-parser errors carry a status but are not AppErrors.
  if (typeof error === 'object' && error !== null && 'status' in error && 'type' in error) {
    const status = Number((error as { status?: unknown }).status);
    if (status === 400) {
      res.status(400).json(envelope('INVALID_REQUEST', 'Malformed request body', req.requestId));
      return;
    }
  }

  logger.error({ err: error, request_id: req.requestId }, 'unhandled error');
  const message = env.NODE_ENV === 'production' ? 'Something went wrong' : String(error);
  res.status(500).json(envelope('INTERNAL', message, req.requestId));
};
