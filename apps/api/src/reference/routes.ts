import { AssignmentRoleCodeSchema } from '@aasb/contracts';
import { Router } from 'express';

import { AppError } from '../http/errors.js';

import type { AuthContext } from '../auth/context.js';
import type { PrismaClient } from '../generated/prisma/client.js';
import type { RequestHandler } from 'express';

/** The roles that may hold each assignment type. Mirrors the V3 mapping the RBAC matrix describes. */
const ROLES_BY_ASSIGNMENT = {
  BRANCH: ['branchmanager', 'branchclerk', 'manager', 'clerk'],
  ADJUSTER: ['adjuster'],
  EDITOR: ['editor'],
  CLERK: ['clerk', 'branchclerk'],
} as const;

const AssignmentRoleQuery = AssignmentRoleCodeSchema.optional();

/** Any `casefile.assign.*` permission is enough to read the pickers. */
const canAssign: RequestHandler = (req, _res, next) => {
  const auth: AuthContext | undefined = req.auth;
  if (!auth) throw AppError.unauthenticated();
  if (!auth.permissions.some((permission) => permission.startsWith('casefile.assign.'))) {
    throw AppError.forbidden('You cannot assign casefiles');
  }
  next();
};

/**
 * Small, purpose-built lookups for the assignment dialogs. They are not the master-data screens (P5-02); they exist so a
 * manager can pick a person or a branch without downloading the whole user table.
 */
export function referenceRouter(prisma: PrismaClient): Router {
  const router = Router();

  router.get('/branches', canAssign, async (req, res) => {
    const auth = req.auth;
    if (!auth) throw AppError.unauthenticated();

    const branches = await prisma.branch.findMany({
      where: { tenant_id: auth.tenant_id, deleted_at: null, is_active: true },
      orderBy: { name: 'asc' },
      select: { id: true, code: true, name: true },
    });

    res.json({ data: branches.map((branch) => ({ id: Number(branch.id), code: branch.code, name: branch.name })) });
  });

  router.get('/assignees', canAssign, async (req, res) => {
    const auth = req.auth;
    if (!auth) throw AppError.unauthenticated();

    const parsed = AssignmentRoleQuery.safeParse(req.query['role']);
    if (!parsed.success) throw new AppError('INVALID_REQUEST', 'role must be BRANCH, ADJUSTER, EDITOR or CLERK');
    const assignmentRole = parsed.data ?? 'ADJUSTER';
    const roleCodes = ROLES_BY_ASSIGNMENT[assignmentRole];

    const users = await prisma.user.findMany({
      where: {
        tenant_id: auth.tenant_id,
        is_active: true,
        deleted_at: null,
        user_roles: { some: { role: { code: { in: [...roleCodes] } } } },
      },
      orderBy: [{ full_name: 'asc' }],
      select: { id: true, username: true, full_name: true },
      take: 200,
    });

    res.json({
      data: users.map((user) => ({ id: Number(user.id), username: user.username, full_name: user.full_name })),
    });
  });

  return router;
}
