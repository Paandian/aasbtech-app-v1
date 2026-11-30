/**
 * Idempotent seed: tenant, permissions, the 12 role bundles, the BI workflow (9 phases, 20 actions, 37 transitions)
 * and the document type lookup.
 *
 * Sources:
 *   * roles, capability matrix .......... srs/05-rbac-matrix.md
 *   * permission names ................. srs/to-be/02-api-contract.md
 *   * phase / work_state model ......... srs/10-workflow-redesign-proposal.md
 *   * 23 legacy actions ................ srs/04-workflow-state-machine.md
 *   * document types ................... db:documents.Type distinct values
 *
 * Run with `pnpm db:seed`. A second run must change nothing (upserts + a set diff on role_permission).
 */

import { PERMISSION_CODES, PERMISSION_DESCRIPTIONS, PHASES } from '@aasb/contracts';

import { hashPassword } from '../apps/api/src/auth/password.js';
import { createPrismaClient } from '../apps/api/src/db/prisma.js';

import type { CaseActionCode } from '@aasb/contracts';

const prisma = createPrismaClient();

const TENANT = {
  code: 'AASB',
  name: 'Associated Adjusters Sdn Bhd',
  slug: 'aasb',
  shortName: 'AASB',
  footerNote: 'Licensed Loss Adjusters & Investigators',
} as const;

// ---------------------------------------------------------------------------------------------------------------
// Permissions — srs/to-be/02, "Permissions". Roles are bundles of these; a route checks a permission, never a role.
// ---------------------------------------------------------------------------------------------------------------

const PERMISSIONS = PERMISSION_CODES.map((code) => ({
  code,
  description: PERMISSION_DESCRIPTIONS[code],
}));

const ALL_CODES = PERMISSIONS.map((p) => p.code);

const clerkBundle = [
  'casefile.read.all',
  'casefile.nric.read',
  'casefile.create',
  'casefile.update',
  'casefile.assign.branch',
  'casefile.assign.adjuster',
  'casefile.assign.editor',
  'casefile.assign.clerk',
  'casefile.transfer',
  'casefile.fraud.flag',
  'casefile.transition.format',
  'casefile.transition.invoice',
  'casefile.transition.dispatch',
  'casefile.transition.close',
  'casefile.cancel',
  'document.read',
  'document.upload',
  'report.view',
  'report.export',
  'integration.view',
  'integration.approve',
];

const managerBundle = [
  ...clerkBundle,
  'casefile.transition.approve',
  // V3 managers could act as editors; the editing steps were not exclusive to the editor role.
  'casefile.transition.edit',
  'document.delete',
  'claim.read.all',
  'claim.review.manager',
];

/** Branch-scoped variants: same capabilities, different read scope (srs/05 "Data visibility and branch scope"). */
const branchScoped = (codes: ReadonlyArray<string>): string[] =>
  codes.map((c) => (c === 'casefile.read.all' ? 'casefile.read.branch' : c));

/**
 * HQ-only registration and branch handoff. A branch takes the file over after HQ has sent it: it may accept and
 * transfer an adjuster/clerk, but it may not create a file or move it to another branch. This is an owner decision
 * that deliberately narrows the V3/SRS role matrix.
 */
const BRANCH_ROLE_EXCLUDED = [
  'casefile.create',
  'casefile.assign.branch',
  'casefile.update',
  'casefile.cancel',
  'integration.view',
  'integration.approve',
] as const;
const branchRoleBundle = (codes: ReadonlyArray<string>): string[] =>
  branchScoped(codes).filter((code) => !(BRANCH_ROLE_EXCLUDED as readonly string[]).includes(code));

const ROLES: ReadonlyArray<{ code: string; name_en: string; permissions: ReadonlyArray<string> }> = [
  {
    code: 'adjuster',
    name_en: 'Adjuster',
    permissions: [
      'casefile.read.assigned',
      'casefile.nric.read',
      'casefile.transition.investigate',
      'document.read',
      'document.upload',
      'claim.read.own',
      'claim.submit',
    ],
  },
  {
    code: 'editor',
    name_en: 'Editor',
    permissions: ['casefile.read.assigned', 'casefile.transition.edit', 'document.read', 'document.upload'],
  },
  { code: 'clerk', name_en: 'Clerk', permissions: clerkBundle },
  { code: 'branchclerk', name_en: 'Branch Clerk', permissions: branchRoleBundle(clerkBundle) },
  { code: 'manager', name_en: 'Manager', permissions: managerBundle },
  {
    code: 'branchmanager',
    name_en: 'Branch Manager',
    // V3 only let ADMIN/MANAGER delete a document from the documents tab; branch managers may approve later through
    // the deferred delete-request flow, but cannot delete directly.
    permissions: branchRoleBundle(managerBundle).filter((code) => code !== 'document.delete'),
  },
  {
    code: 'director',
    name_en: 'Director',
    permissions: ['casefile.read.all', 'report.view', 'dashboard.director.view'],
  },
  { code: 'account', name_en: 'Account', permissions: ['report.view'] },
  {
    code: 'admin',
    name_en: 'Administrator',
    permissions: ALL_CODES.filter((c) => c !== 'admin.settings' && c !== 'admin.jobs'),
  },
  { code: 'super_admin', name_en: 'Super Administrator', permissions: ALL_CODES },
  {
    code: 'payroll_clerk',
    name_en: 'Payroll Clerk',
    permissions: ['claim.read.all', 'claim.review.payroll_clerk'],
  },
  {
    code: 'payroll_manager',
    name_en: 'Payroll Manager',
    permissions: ['claim.read.all', 'claim.review.payroll_manager', 'claim.pay'],
  },
];

// ---------------------------------------------------------------------------------------------------------------
// BI workflow — 9 phases, 7 work states, reversible 1:1 onto the 18 legacy stage codes.
// ---------------------------------------------------------------------------------------------------------------

type TransitionSeed = {
  action_code: CaseActionCode;
  from_phase: string;
  from_state: string;
  to_phase: string;
  to_state: string;
  required_permission: string;
  requires_comment?: boolean;
  requires_assignee_role?: string;
};

/**
 * 20 actions. The three V3 transfers (branch, adjuster, clerk) are assignment operations, not transitions: V4 ends one
 * assignment and opens another without resetting the phase (srs/10 "Assignments instead of columns").
 */
const TRANSITION_SEEDS: ReadonlyArray<TransitionSeed> = [
  // Intake
  {
    action_code: 'APPLY_DOCUMENT',
    from_phase: 'INTAKE',
    from_state: 'UNASSIGNED',
    to_phase: 'INTAKE',
    to_state: 'WAITING',
    required_permission: 'casefile.update',
  },
  {
    action_code: 'ASSIGN_BRANCH',
    from_phase: 'INTAKE',
    from_state: 'UNASSIGNED',
    to_phase: 'INTAKE',
    to_state: 'ASSIGNED',
    required_permission: 'casefile.assign.branch',
  },
  {
    action_code: 'ASSIGN_BRANCH',
    from_phase: 'INTAKE',
    from_state: 'WAITING',
    to_phase: 'INTAKE',
    to_state: 'ASSIGNED',
    required_permission: 'casefile.assign.branch',
  },
  {
    action_code: 'BRANCH_ACCEPT',
    from_phase: 'INTAKE',
    from_state: 'ASSIGNED',
    to_phase: 'INVESTIGATION',
    to_state: 'ASSIGNED',
    required_permission: 'casefile.assign.adjuster',
  },

  // Investigation
  {
    action_code: 'ACCEPT_ASSIGNMENT',
    from_phase: 'INVESTIGATION',
    from_state: 'ASSIGNED',
    to_phase: 'INVESTIGATION',
    to_state: 'IN_PROGRESS',
    required_permission: 'casefile.transition.investigate',
    requires_assignee_role: 'ADJUSTER',
  },
  {
    action_code: 'COMPLETE_INVESTIGATION',
    from_phase: 'INVESTIGATION',
    from_state: 'IN_PROGRESS',
    to_phase: 'EDITING',
    to_state: 'UNASSIGNED',
    required_permission: 'casefile.transition.investigate',
    requires_assignee_role: 'ADJUSTER',
  },

  // Editing
  {
    action_code: 'ASSIGN_EDITOR',
    from_phase: 'EDITING',
    from_state: 'UNASSIGNED',
    to_phase: 'EDITING',
    to_state: 'ASSIGNED',
    required_permission: 'casefile.assign.editor',
  },
  {
    action_code: 'ACCEPT_EDITING',
    from_phase: 'EDITING',
    from_state: 'ASSIGNED',
    to_phase: 'EDITING',
    to_state: 'IN_PROGRESS',
    required_permission: 'casefile.transition.edit',
    requires_assignee_role: 'EDITOR',
  },
  {
    action_code: 'COMPLETE_EDITING',
    from_phase: 'EDITING',
    from_state: 'IN_PROGRESS',
    to_phase: 'APPROVAL',
    to_state: 'IN_PROGRESS',
    required_permission: 'casefile.transition.edit',
    requires_assignee_role: 'EDITOR',
  },

  // Approval
  {
    action_code: 'HOLD_APPROVAL',
    from_phase: 'APPROVAL',
    from_state: 'IN_PROGRESS',
    to_phase: 'APPROVAL',
    to_state: 'ON_HOLD',
    required_permission: 'casefile.transition.approve',
  },
  {
    action_code: 'APPROVE_REPORT',
    from_phase: 'APPROVAL',
    from_state: 'ON_HOLD',
    to_phase: 'FORMATTING',
    to_state: 'UNASSIGNED',
    required_permission: 'casefile.transition.approve',
  },
  {
    action_code: 'REINVESTIGATE',
    from_phase: 'APPROVAL',
    from_state: 'ON_HOLD',
    to_phase: 'INTAKE',
    to_state: 'ASSIGNED',
    required_permission: 'casefile.transition.approve',
    requires_comment: true,
  },
  {
    action_code: 'REEDIT',
    from_phase: 'APPROVAL',
    from_state: 'ON_HOLD',
    to_phase: 'EDITING',
    to_state: 'UNASSIGNED',
    required_permission: 'casefile.transition.approve',
    requires_comment: true,
  },

  // Formatting
  {
    action_code: 'ASSIGN_CLERK',
    from_phase: 'FORMATTING',
    from_state: 'UNASSIGNED',
    to_phase: 'FORMATTING',
    to_state: 'ASSIGNED',
    required_permission: 'casefile.assign.clerk',
  },
  {
    action_code: 'ASSIGN_CLERK',
    from_phase: 'EDITING',
    from_state: 'UNASSIGNED',
    to_phase: 'FORMATTING',
    to_state: 'ASSIGNED',
    required_permission: 'casefile.assign.clerk',
  },
  {
    action_code: 'ACCEPT_FORMATTING',
    from_phase: 'FORMATTING',
    from_state: 'ASSIGNED',
    to_phase: 'FORMATTING',
    to_state: 'IN_PROGRESS',
    required_permission: 'casefile.transition.format',
    requires_assignee_role: 'CLERK',
  },
  {
    action_code: 'COMPLETE_FORMATTING',
    from_phase: 'FORMATTING',
    from_state: 'IN_PROGRESS',
    to_phase: 'INVOICING',
    to_state: 'IN_PROGRESS',
    required_permission: 'casefile.transition.format',
    requires_assignee_role: 'CLERK',
  },

  // Invoicing and dispatch
  {
    action_code: 'INVOICE',
    from_phase: 'INVOICING',
    from_state: 'IN_PROGRESS',
    to_phase: 'DISPATCH',
    to_state: 'READY',
    required_permission: 'casefile.transition.invoice',
  },
  {
    action_code: 'DISPATCH',
    from_phase: 'DISPATCH',
    from_state: 'READY',
    to_phase: 'DISPATCH',
    to_state: 'IN_PROGRESS',
    required_permission: 'casefile.transition.dispatch',
  },
  {
    action_code: 'CONFIRM_DISPATCH',
    from_phase: 'DISPATCH',
    from_state: 'IN_PROGRESS',
    to_phase: 'CLOSED',
    to_state: 'DONE',
    required_permission: 'casefile.transition.close',
  },
  {
    action_code: 'CLOSE',
    from_phase: 'DISPATCH',
    from_state: 'READY',
    to_phase: 'CLOSED',
    to_state: 'DONE',
    required_permission: 'casefile.transition.close',
  },
];

/**
 * Cancel is available from any live position. V3 expressed it as "any except CLO/CANC"; V4 makes each from-state an
 * explicit row so the rule is data, not a special case in code.
 */
const CANCELLABLE_STATES: ReadonlyArray<readonly [string, string]> = [
  ['INTAKE', 'UNASSIGNED'],
  ['INTAKE', 'WAITING'],
  ['INTAKE', 'ASSIGNED'],
  ['INVESTIGATION', 'ASSIGNED'],
  ['INVESTIGATION', 'IN_PROGRESS'],
  ['EDITING', 'UNASSIGNED'],
  ['EDITING', 'ASSIGNED'],
  ['EDITING', 'IN_PROGRESS'],
  ['APPROVAL', 'IN_PROGRESS'],
  ['APPROVAL', 'ON_HOLD'],
  ['FORMATTING', 'UNASSIGNED'],
  ['FORMATTING', 'ASSIGNED'],
  ['FORMATTING', 'IN_PROGRESS'],
  ['INVOICING', 'IN_PROGRESS'],
  ['DISPATCH', 'READY'],
  ['DISPATCH', 'IN_PROGRESS'],
];

// ---------------------------------------------------------------------------------------------------------------
// Document types — the 15 distinct db:documents.Type values, empty/null folded into UNKNOWN.
// ---------------------------------------------------------------------------------------------------------------

const DOCUMENT_TYPES: ReadonlyArray<{ code: string; name_en: string }> = [
  { code: 'ADJUSTERS_REPORT_DOCUMENTS', name_en: 'Adjusters Report & Documents' },
  { code: 'ADJUSTER_REPORT', name_en: 'Adjuster Report' },
  { code: 'POLICE_REPORTS', name_en: 'Police Reports' },
  { code: 'OTHER_CLAIM_DOCUMENTS', name_en: 'Other Claim Documents' },
  { code: 'JPJ_REPORT', name_en: 'JPJ Report' },
  { code: 'POLICE_OUTCOME', name_en: 'Police Out-Come' },
  { code: 'INSURERS_INSTRUCTION', name_en: 'Insurers Instruction' },
  { code: 'STATUTORY_DECLARATION', name_en: 'Statutory Declaration' },
  { code: 'SOLICITORS_INSTRUCTION', name_en: 'Solicitors Instruction' },
  { code: 'EMPLOYMENT_LETTERS', name_en: 'Employment letters' },
  { code: 'POLICE_DOCUMENTS_FULL_SET', name_en: 'Police Documents (Full Set)' },
  { code: 'COURT_DOCUMENTS', name_en: 'Court Documents' },
  { code: 'MEDICAL_REPORT', name_en: 'Medical Report' },
  { code: 'COVER_NOTE_POLICY', name_en: 'Cover Note / Policy' },
  { code: 'UNKNOWN', name_en: 'Unknown' },
];

// ---------------------------------------------------------------------------------------------------------------
// Seed
// ---------------------------------------------------------------------------------------------------------------

async function main(): Promise<void> {
  const tenant = await prisma.tenant.upsert({
    where: { code: TENANT.code },
    // Branding is editable in ADM-6; a second seed must not overwrite the tenant profile.
    update: {},
    create: {
      code: TENANT.code,
      name: TENANT.name,
      slug: TENANT.slug,
      short_name: TENANT.shortName,
      footer_note: TENANT.footerNote,
    },
  });

  // Permissions
  for (const permission of PERMISSIONS) {
    const existing = await prisma.permission.findUnique({ where: { code: permission.code } });
    if (!existing) {
      await prisma.permission.create({ data: permission });
    } else if (existing.description !== permission.description) {
      await prisma.permission.update({
        where: { id: existing.id },
        data: { description: permission.description },
      });
    }
  }
  const permissionRows = await prisma.permission.findMany();
  const permissionIdByCode = new Map(permissionRows.map((row) => [row.code, row.id]));

  const missing = PERMISSIONS.filter((p) => !permissionIdByCode.has(p.code));
  if (missing.length > 0) {
    throw new Error(`permissions not persisted: ${missing.map((p) => p.code).join(', ')}`);
  }

  const permissionIdOf = (code: string): bigint => {
    const id = permissionIdByCode.get(code);
    if (id === undefined) {
      throw new Error(`unknown permission: ${code}`);
    }
    return id;
  };

  // Roles and their bundles
  for (const roleSeed of ROLES) {
    const unknown = roleSeed.permissions.filter((code) => !permissionIdByCode.has(code));
    if (unknown.length > 0) {
      throw new Error(`role ${roleSeed.code} references unknown permissions: ${unknown.join(', ')}`);
    }

    const roleWhere = { tenant_id_code: { tenant_id: tenant.id, code: roleSeed.code } } as const;
    const existingRole = await prisma.role.findUnique({ where: roleWhere });
    const role =
      existingRole ??
      (await prisma.role.create({
        data: {
          tenant_id: tenant.id,
          code: roleSeed.code,
          name_en: roleSeed.name_en,
          is_system: true,
        },
      }));

    // Only write when a value actually differs, so a second seed run performs no UPDATE at all.
    if (existingRole && (existingRole.name_en !== roleSeed.name_en || !existingRole.is_system)) {
      await prisma.role.update({
        where: { id: role.id },
        data: { name_en: roleSeed.name_en, is_system: true },
      });
    }

    const desired = new Set(roleSeed.permissions.map((code) => String(permissionIdOf(code))));
    const current = await prisma.rolePermission.findMany({ where: { role_id: role.id } });
    const currentIds = new Set(current.map((row) => String(row.permission_id)));

    const toAdd = roleSeed.permissions
      .filter((code) => !currentIds.has(String(permissionIdOf(code))))
      .map((code) => ({ role_id: role.id, permission_id: permissionIdOf(code) }));

    const toRemove = current.filter((row) => !desired.has(String(row.permission_id))).map((row) => row.permission_id);

    if (toAdd.length > 0) {
      await prisma.rolePermission.createMany({ data: toAdd });
    }
    if (toRemove.length > 0) {
      await prisma.rolePermission.deleteMany({
        where: { role_id: role.id, permission_id: { in: toRemove } },
      });
    }
  }

  // BI workflow
  const definitionWhere = { tenant_id_code: { tenant_id: tenant.id, code: 'BI' } } as const;
  const existingDefinition = await prisma.workflowDefinition.findUnique({ where: definitionWhere });
  const definition =
    existingDefinition ??
    (await prisma.workflowDefinition.create({
      data: { tenant_id: tenant.id, code: 'BI', name: 'Bodily Injury' },
    }));

  if (existingDefinition && (existingDefinition.name !== 'Bodily Injury' || !existingDefinition.is_active)) {
    await prisma.workflowDefinition.update({
      where: { id: definition.id },
      data: { name: 'Bodily Injury', is_active: true },
    });
  }

  for (const phase of PHASES) {
    const phaseWhere = {
      workflow_definition_id_code: { workflow_definition_id: definition.id, code: phase.code },
    } as const;
    const existingPhase = await prisma.workflowPhase.findUnique({ where: phaseWhere });

    if (!existingPhase) {
      await prisma.workflowPhase.create({ data: { workflow_definition_id: definition.id, ...phase } });
      continue;
    }

    const changed =
      existingPhase.name_en !== phase.name_en ||
      existingPhase.sort_order !== phase.sort_order ||
      existingPhase.is_terminal !== phase.is_terminal ||
      existingPhase.is_archived !== phase.is_archived;

    if (changed) {
      await prisma.workflowPhase.update({
        where: { id: existingPhase.id },
        data: {
          name_en: phase.name_en,
          sort_order: phase.sort_order,
          is_terminal: phase.is_terminal,
          is_archived: phase.is_archived,
        },
      });
    }
  }

  const cancelTransitions: TransitionSeed[] = CANCELLABLE_STATES.map(([fromPhase, fromState]) => ({
    action_code: 'CANCEL',
    from_phase: fromPhase,
    from_state: fromState,
    to_phase: 'CANCELLED',
    to_state: 'DONE',
    required_permission: 'casefile.cancel',
    requires_comment: true,
  }));

  const transitions: TransitionSeed[] = [...TRANSITION_SEEDS, ...cancelTransitions];

  const knownPermissions = new Set<string>(PERMISSIONS.map((p) => p.code));
  for (const transition of transitions) {
    if (!knownPermissions.has(transition.required_permission)) {
      throw new Error(
        `transition ${transition.action_code} requires unknown permission ${transition.required_permission}`,
      );
    }
    const data = {
      required_permission: transition.required_permission,
      requires_comment: transition.requires_comment ?? false,
      requires_assignee_role: transition.requires_assignee_role ?? null,
      to_phase: transition.to_phase,
      to_state: transition.to_state,
    };
    const transitionWhere = {
      workflow_definition_id_action_code_from_phase_from_state: {
        workflow_definition_id: definition.id,
        action_code: transition.action_code,
        from_phase: transition.from_phase,
        from_state: transition.from_state,
      },
    } as const;
    const existingTransition = await prisma.workflowTransition.findUnique({ where: transitionWhere });

    if (!existingTransition) {
      await prisma.workflowTransition.create({
        data: {
          workflow_definition_id: definition.id,
          action_code: transition.action_code,
          from_phase: transition.from_phase,
          from_state: transition.from_state,
          ...data,
        },
      });
      continue;
    }

    const changed =
      existingTransition.required_permission !== data.required_permission ||
      existingTransition.requires_comment !== data.requires_comment ||
      existingTransition.requires_assignee_role !== data.requires_assignee_role ||
      existingTransition.to_phase !== data.to_phase ||
      existingTransition.to_state !== data.to_state;

    if (changed) {
      await prisma.workflowTransition.update({ where: { id: existingTransition.id }, data });
    }
  }

  // Document types
  for (const type of DOCUMENT_TYPES) {
    const typeWhere = { tenant_id_code: { tenant_id: tenant.id, code: type.code } } as const;
    const existingType = await prisma.documentType.findUnique({ where: typeWhere });

    if (!existingType) {
      await prisma.documentType.create({
        data: { tenant_id: tenant.id, code: type.code, name_en: type.name_en },
      });
    } else if (existingType.name_en !== type.name_en || !existingType.is_active) {
      await prisma.documentType.update({
        where: { id: existingType.id },
        data: { name_en: type.name_en, is_active: true },
      });
    }
  }

  // Development sign-in account. No credentials means no account: production must never seed one from a template.
  const adminEmail = process.env['SEED_ADMIN_EMAIL']?.trim();
  const adminPassword = process.env['SEED_ADMIN_PASSWORD'];
  const adminUsername = process.env['SEED_ADMIN_USERNAME']?.trim() || 'admin';

  if (adminEmail && adminPassword) {
    if (adminPassword.length < 8) {
      throw new Error('SEED_ADMIN_PASSWORD must be at least 8 characters');
    }

    const existingAdmin = await prisma.user.findUnique({
      where: { tenant_id_email: { tenant_id: tenant.id, email: adminEmail } },
    });
    // A migrated V3 database already has an `Admin` user; MySQL compares usernames case-insensitively, so creating
    // another `admin` would fail. The migrated account is the intended login; skip the development account.
    const usernameTaken = await prisma.user.findFirst({
      where: { tenant_id: tenant.id, username: adminUsername },
      select: { id: true },
    });

    if (!existingAdmin && usernameTaken === null) {
      const superAdmin = await prisma.role.findUnique({
        where: { tenant_id_code: { tenant_id: tenant.id, code: 'super_admin' } },
      });
      if (!superAdmin) {
        throw new Error('super_admin role is missing; run the role seed first');
      }

      const admin = await prisma.user.create({
        data: {
          tenant_id: tenant.id,
          username: adminUsername,
          email: adminEmail,
          full_name: 'AASB Administrator',
          password_hash: await hashPassword(adminPassword),
          is_active: true,
        },
      });
      await prisma.userRole.create({ data: { user_id: admin.id, role_id: superAdmin.id } });
    }

    console.log(
      `  admin user ${adminEmail} ${
        existingAdmin
          ? 'already present'
          : usernameTaken === null
            ? 'created'
            : `skipped (username ${adminUsername} exists)`
      }`,
    );
  } else {
    console.log('  admin user skipped (set SEED_ADMIN_EMAIL and SEED_ADMIN_PASSWORD to create one)');
  }

  const [roles, permissions, phases, transitionCount, documentTypes] = await Promise.all([
    prisma.role.count({ where: { tenant_id: tenant.id } }),
    prisma.permission.count(),
    prisma.workflowPhase.count({ where: { workflow_definition_id: definition.id } }),
    prisma.workflowTransition.count({ where: { workflow_definition_id: definition.id } }),
    prisma.documentType.count({ where: { tenant_id: tenant.id } }),
  ]);

  const rolePermissionCount = await prisma.rolePermission.count({
    where: { role: { tenant_id: tenant.id } },
  });

  console.log('seed complete');
  console.log(`  tenant ${tenant.code} (id ${tenant.id})`);
  console.log(`  roles ${roles} · permissions ${permissions} · role_permission ${rolePermissionCount}`);
  console.log(`  workflow BI: ${phases} phases · ${transitionCount} transitions · ${TRANSITIONS_BY_ACTION} actions`);
  console.log(`  document types ${documentTypes}`);
}

/** Distinct action codes, reported so a missing action is visible in the seed output. */
const TRANSITIONS_BY_ACTION = new Set([...TRANSITION_SEEDS.map((t) => t.action_code), 'CANCEL']).size;

main()
  .then(async () => {
    await prisma.$disconnect();
  })
  .catch(async (error: unknown) => {
    console.error(error);
    await prisma.$disconnect();
    process.exitCode = 1;
  });
