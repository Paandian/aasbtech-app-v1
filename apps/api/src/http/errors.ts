import { type ErrorCode, type ErrorDetail, HTTP_STATUS_BY_ERROR } from '@aasb/contracts';

/**
 * A failure the client is allowed to see. The code is stable; the message is human-readable and may change.
 * Anything not thrown as an AppError becomes INTERNAL and is never echoed to the caller.
 */
export class AppError extends Error {
  readonly code: ErrorCode;
  readonly status: number;
  readonly details: ErrorDetail[] | undefined;

  constructor(code: ErrorCode, message: string, details?: ErrorDetail[]) {
    super(message);
    this.name = 'AppError';
    this.code = code;
    this.status = HTTP_STATUS_BY_ERROR[code];
    this.details = details;
  }

  static notFound(message = 'Resource not found'): AppError {
    return new AppError('NOT_FOUND', message);
  }

  static forbidden(message = 'You do not have permission to do that'): AppError {
    return new AppError('FORBIDDEN', message);
  }

  static unauthenticated(message = 'Sign in to continue'): AppError {
    return new AppError('UNAUTHENTICATED', message);
  }

  static invalidTransition(message: string): AppError {
    return new AppError('INVALID_TRANSITION', message);
  }

  static staleVersion(message = 'This record changed since you loaded it'): AppError {
    return new AppError('STALE_VERSION', message);
  }

  static businessRule(message: string, details?: ErrorDetail[]): AppError {
    return new AppError('BUSINESS_RULE_VIOLATION', message, details);
  }

  static maintenance(message: string): AppError {
    return new AppError('MAINTENANCE', message);
  }
}
