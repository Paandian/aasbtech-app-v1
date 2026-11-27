import { AssignmentRoleCodeSchema } from '@aasb/contracts';
import { Router } from 'express';

import { AppError } from '../http/errors.js';

import type { AuthContext } from '../auth/context.js';
import type { PrismaClient } from '../generated/prisma/client.js';
import type { RequestHandler } from 'express';

/**
 * The role vocabulary for each assignment, not a permission. AASB's branch process is narrower than "can do the next
 * action": only an adjuster can be assigned as adjuster, only a branch clerk/manager as clerk, and an editor or branch
 * manager as editor. Branch managers are also branch-scoped for the editor picker.
 */
const ROLES_BY_ASSIGNMENT: Record<string, readonly string[]> = {
  BRANCH: ['branchmanager', 'branchclerk'],
  ADJUSTER: ['adjuster'],
  EDITOR: ['editor', 'branchmanager'],
  CLERK: ['branchclerk', 'branchmanager'],
};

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
 * Any signed-in user may read the master lookups: Detail-Search is tenant-wide and its filter pickers must work for
 * every role. The create/edit dialogs remain permission-gated at their own routes.
 */
/** The upload dialog needs the document-type list; uploaders and deleters may read it. */
const canUploadDocument: RequestHandler = (req, _res, next) => {
  const auth: AuthContext | undefined = req.auth;
  if (!auth) throw AppError.unauthenticated();
  if (!auth.permissions.includes('document.upload') && !auth.permissions.includes('document.delete')) {
    throw AppError.forbidden('Missing permission: document.upload');
  }
  next();
};

/**
 * Small, purpose-built lookups for the assignment dialogs. They are not the master-data screens (P5-02); they exist so a
 * manager can pick a person or a branch without downloading the whole user table.
 */
export function referenceRouter(prisma: PrismaClient): Router {
  const router = Router();

  router.get('/document-types', canUploadDocument, async (req, res) => {
    const auth = req.auth;
    if (!auth) throw AppError.unauthenticated();

    const types = await prisma.documentType.findMany({
      where: { tenant_id: auth.tenant_id, is_active: true },
      orderBy: { name_en: 'asc' },
      select: { id: true, code: true, name_en: true },
    });

    res.json({
      data: types.map((type) => ({ id: Number(type.id), code: type.code, name_en: type.name_en })),
    });
  });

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

  /** Detail-Search adjuster picker: any signed-in user, no casefile scope, optional branch filter. */
  router.get('/adjusters', async (req, res) => {
    const auth = req.auth;
    if (!auth) throw AppError.unauthenticated();

    const branchParam = req.query['branch_id'];
    const branchId = typeof branchParam === 'string' && /^\d{1,12}$/.test(branchParam) ? BigInt(branchParam) : null;
    if (branchId === null) {
      res.json({ data: [] });
      return;
    }

    const users = await prisma.user.findMany({
      where: {
        tenant_id: auth.tenant_id,
        is_active: true,
        deleted_at: null,
        user_roles: { some: { role: { code: 'adjuster' } } },
        user_branches: { some: { branch_id: branchId } },
      },
      orderBy: [{ full_name: 'asc' }],
      select: { id: true, username: true, full_name: true },
      take: 200,
    });

    res.json({
      data: users.map((user) => ({ id: Number(user.id), username: user.username, full_name: user.full_name })),
    });
  });

  router.get('/assignees', canAssign, async (req, res) => {
    const auth = req.auth;
    if (!auth) throw AppError.unauthenticated();

    const parsed = AssignmentRoleQuery.safeParse(req.query['role']);
    if (!parsed.success) throw new AppError('INVALID_REQUEST', 'role must be BRANCH, ADJUSTER, EDITOR or CLERK');
    const assignmentRole = parsed.data ?? 'ADJUSTER';
    const branchParam = req.query['branch_id'];
    const branchId = typeof branchParam === 'string' && /^\d{1,12}$/.test(branchParam) ? BigInt(branchParam) : null;

    // Adjusters and clerks must come from the file's branch. Without a branch there is no valid person to offer.
    if (
      branchId === null &&
      (assignmentRole === 'ADJUSTER' || assignmentRole === 'CLERK' || assignmentRole === 'BRANCH')
    ) {
      res.json({ data: [] });
      return;
    }

    const roles = ROLES_BY_ASSIGNMENT[assignmentRole] ?? [];
    const where =
      assignmentRole === 'EDITOR'
        ? {
            OR: [
              { user_roles: { some: { role: { code: 'editor' } } } },
              ...(branchId === null
                ? []
                : [
                    {
                      user_roles: { some: { role: { code: 'branchmanager' } } },
                      user_branches: { some: { branch_id: branchId } },
                    },
                  ]),
            ],
          }
        : {
            user_roles: { some: { role: { code: { in: [...roles] } } } },
            ...(branchId === null ? {} : { user_branches: { some: { branch_id: branchId } } }),
          };

    const users = await prisma.user.findMany({
      where: {
        tenant_id: auth.tenant_id,
        is_active: true,
        deleted_at: null,
        ...where,
      },
      orderBy: [{ full_name: 'asc' }],
      select: { id: true, username: true, full_name: true },
      take: 200,
    });

    res.json({
      data: users.map((user) => ({ id: Number(user.id), username: user.username, full_name: user.full_name })),
    });
  });

  router.get('/master', async (req, res) => {
    const auth = req.auth;
    if (!auth) throw AppError.unauthenticated();

    const [branches, departments, classifications, insurers, handlers, states, districts] = await Promise.all([
      prisma.branch.findMany({
        where: { tenant_id: auth.tenant_id, deleted_at: null, is_active: true },
        orderBy: { name: 'asc' },
        select: { id: true, code: true, name: true },
      }),
      prisma.department.findMany({
        where: { tenant_id: auth.tenant_id, deleted_at: null, is_active: true },
        orderBy: { name: 'asc' },
        select: { id: true, code: true, name: true },
      }),
      prisma.fileClassification.findMany({
        where: {
          is_active: true,
          department: { tenant_id: auth.tenant_id, deleted_at: null, is_active: true },
        },
        orderBy: { code: 'asc' },
        select: { id: true, department_id: true, code: true, description: true },
      }),
      prisma.insurer.findMany({
        where: { tenant_id: auth.tenant_id, deleted_at: null, is_active: true },
        orderBy: { name: 'asc' },
        select: { id: true, name: true },
      }),
      prisma.handler.findMany({
        where: {
          is_active: true,
          insurer: { tenant_id: auth.tenant_id, deleted_at: null, is_active: true },
        },
        orderBy: { name: 'asc' },
        select: { id: true, insurer_id: true, name: true },
      }),
      prisma.state.findMany({
        where: { tenant_id: auth.tenant_id, is_active: true },
        orderBy: { name: 'asc' },
        select: { id: true, name: true },
      }),
      prisma.district.findMany({
        where: { is_active: true, state: { tenant_id: auth.tenant_id, is_active: true } },
        orderBy: { name: 'asc' },
        select: { id: true, state_id: true, name: true },
      }),
    ]);

    const id = (value: bigint): number => Number(value);

    res.json({
      data: {
        branches: branches.map((row) => ({ id: id(row.id), code: row.code, name: row.name })),
        departments: departments.map((row) => ({ id: id(row.id), code: row.code, name: row.name })),
        classifications: classifications.map((row) => ({
          id: id(row.id),
          department_id: id(row.department_id),
          code: row.code,
          description: row.description,
        })),
        insurers: insurers.map((row) => ({ id: id(row.id), name: row.name })),
        handlers: handlers.map((row) => ({ id: id(row.id), insurer_id: id(row.insurer_id), name: row.name })),
        states: states.map((row) => ({ id: id(row.id), name: row.name })),
        districts: districts.map((row) => ({ id: id(row.id), state_id: id(row.state_id), name: row.name })),
      },
    });
  });

  return router;
}
