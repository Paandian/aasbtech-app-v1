import { AppError } from '../http/errors.js';

import type { PermissionCode } from '@aasb/contracts';
import type { RequestHandler } from 'express';

/**
 * The only authorization primitive. Routes declare a permission; they never compare role names — that is the V3 defect
 * the rebuild removes (srs/05-rbac-matrix.md, "Recommended model for V4").
 */
export function requirePermission(permission: PermissionCode): RequestHandler {
  return (req, _res, next) => {
    const auth = req.auth;
    if (!auth) throw AppError.unauthenticated();
    if (!auth.permissions.includes(permission)) {
      throw AppError.forbidden(`Missing permission: ${permission}`);
    }
    next();
  };
}
