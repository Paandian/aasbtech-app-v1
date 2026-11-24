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

import { createPrismaClient } from '../apps/api/src/db/prisma.js';

const prisma = createPrismaClient();

const TENANT = { code: 'AASB', name: 'AASB Adjusters' } as const;

// ---------------------------------------------------------------------------------------------------------------
// Permissions — srs/to-be/02, "Permissions". Roles are bundles of these; a route checks a permission, never a role.
// ---------------------------------------------------------------------------------------------------------------

const PERMISSIONS: ReadonlyArray<{ code: string; description: string }> = [
  { code: 'casefile.read.all', description: 'Read every casefile in the tenant' },
  { code: 'casefile.read.branch', description: "Read casefiles in the user's branches" },
  { code: 'casefile.read.assigned', description: 'Read casefiles where the user is the active assignee' },
  { code: 'casefile.create', description: 'Register a new casefile' },
  { code: 'casefile.update', description: 'Edit casefile fields (never phase or work_state)' },

  { code: 'casefile.transition.investigate', description: 'Accept an investigation and complete it' },
  { code: 'casefile.transition.edit', description: 'Accept editing and complete it' },
  { code: 'casefile.transition.approve', description: 'Hold, approve, re-investigate or re-edit a report' },
  { code: 'casefile.transition.format', description: 'Accept formatting and complete it' },
  { code: 'casefile.transition.invoice', description: 'Capture the invoice and finalise it' },
  { code: 'casefile.transition.dispatch', description: 'Dispatch the file' },
  { code: 'casefile.transition.close', description: 'Confirm dispatch or close the file' },
  { code: 'casefile.cancel', description: 'Cancel a casefile with a reason' },

  { code: 'casefile.assign.branch', description: 'Assign the branch' },
  { code: 'casefile.assign.adjuster', description: 'Accept a branch and assign the adjuster' },
  { code: 'casefile.assign.editor', description: 'Assign the editor' },
  { code: 'casefile.assign.clerk', description: 'Assign the formatting clerk' },
  { code: 'casefile.transfer', description: 'Transfer an existing branch, adjuster or clerk assignment' },

  { code: 'document.read', description: 'Download casefile documents' },
  { code: 'document.upload', description: 'Upload casefile documents' },
  { code: 'document.delete', description: 'Delete a casefile document' },

  { code: 'claim.read.own', description: "Read the user's own monthly claim groups" },
  { code: 'claim.read.all', description: 'Read every monthly claim group' },
  { code: 'claim.submit', description: 'Submit an investigation claim and a monthly group' },
  { code: 'claim.review.manager', description: 'Manager review of a monthly claim group' },
  { code: 'claim.review.payroll_clerk', description: 'First payroll review of a monthly claim group' },
  { code: 'claim.review.payroll_manager', description: 'Second payroll review of a monthly claim group' },
  { code: 'claim.pay', description: 'Record and cancel payment receipts' },

  { code: 'report.view', description: 'View reports and the report catalogue' },
  { code: 'report.export', description: 'Start an asynchronous report export' },

  { code: 'admin.users', description: 'Manage users, roles and assignments' },
  { code: 'admin.masterdata', description: 'Manage branches, departments, insurers, handlers, TAT and lookups' },
  { code: 'admin.settings', description: 'Read and write system settings' },
  { code: 'admin.jobs', description: 'Run jobs and read job history' },
  { code: 'admin.audit', description: 'Read the global audit log' },

  { code: 'integration.view', description: 'View Merimen batches and rows' },
  { code: 'integration.approve', description: 'Approve or reject an integration row into a casefile' },
];

const ALL_CODES = PERMISSIONS.map((p) => p.code);

const clerkBundle = [
  'casefile.read.all',
  'casefile.create',
  'casefile.update',
  'casefile.assign.branch',
  'casefile.assign.adjuster',
  'casefile.assign.editor',
  'casefile.assign.clerk',
  'casefile.transfer',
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
];

const managerBundle = [
  ...clerkBundle,
  'casefile.transition.approve',
  'document.delete',
  'claim.read.all',
  'claim.review.manager',
  'integration.approve',
];

/** Branch-scoped variants: same capabilities, different read scope (srs/05 "Data visibility and branch scope"). */
const branchScoped = (codes: ReadonlyArray<string>): string[] =>
  codes.map((c) => (c === 'casefile.read.all' ? 'casefile.read.branch' : c));

const ROLES: ReadonlyArray<{ code: string; name_en: string; permissions: ReadonlyArray<string> }> = [
  {
    code: 'adjuster',
    name_en: 'Adjuster',
    permissions: [
      'casefile.read.assigned',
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
  { code: 'branchclerk', name_en: 'Branch Clerk', permissions: branchScoped(clerkBundle) },
  { code: 'manager', name_en: 'Manager', permissions: managerBundle },
  { code: 'branchmanager', name_en: 'Branch Manager', permissions: branchScoped(managerBundle) },
  { code: 'director', name_en: 'Director', permissions: ['casefile.read.all', 'report.view'] },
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

const PHASES: ReadonlyArray<{
  code: string;
  name_en: string;
  sort_order: number;
  is_terminal: boolean;
  is_archived: boolean;
}> = [
  { code: 'INTAKE', name_en: 'Intake', sort_order: 10, is_terminal: false, is_archived: false },
  { code: 'INVESTIGATION', name_en: 'Investigation', sort_order: 20, is_terminal: false, is_archived: false },
  { code: 'EDITING', name_en: 'Editing', sort_order: 30, is_terminal: false, is_archived: false },
  { code: 'APPROVAL', name_en: 'Approval', sort_order: 40, is_terminal: false, is_archived: false },
  { code: 'FORMATTING', name_en: 'Formatting', sort_order: 50, is_terminal: false, is_archived: false },
  { code: 'INVOICING', name_en: 'Invoicing', sort_order: 60, is_terminal: false, is_archived: false },
  { code: 'DISPATCH', name_en: 'Dispatch', sort_order: 70, is_terminal: false, is_archived: false },
  { code: 'CLOSED', name_en: 'Closed', sort_order: 80, is_terminal: true, is_archived: true },
  { code: 'CANCELLED', name_en: 'Cancelled', sort_order: 90, is_terminal: true, is_archived: true },
];

type TransitionSeed = {
  action_code: string;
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
    update: { name: TENANT.name },
    create: { code: TENANT.code, name: TENANT.name },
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

    const desired = new Set(roleSeed.permissions.map((code) => String(permissionIdByCode.get(code))));
    const current = await prisma.rolePermission.findMany({ where: { role_id: role.id } });
    const currentIds = new Set(current.map((row) => String(row.permission_id)));

    const toAdd = roleSeed.permissions
      .filter((code) => !currentIds.has(String(permissionIdByCode.get(code))))
      .map((code) => ({ role_id: role.id, permission_id: permissionIdByCode.get(code)! }));

    const toRemove = current
      .filter((row) => !desired.has(String(row.permission_id)))
      .map((row) => row.permission_id);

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

  const transitions: TransitionSeed[] = [
    ...TRANSITION_SEEDS,
    ...CANCELLABLE_STATES.map(([fromPhase, fromState]) => ({
      action_code: 'CANCEL',
      from_phase: fromPhase,
      from_state: fromState,
      to_phase: 'CANCELLED',
      to_state: 'DONE',
      required_permission: 'casefile.cancel',
      requires_comment: true,
    })),
  ];

  const knownPermissions = new Set(PERMISSIONS.map((p) => p.code));
  for (const transition of transitions) {
    if (!knownPermissions.has(transition.required_permission)) {
      throw new Error(`transition ${transition.action_code} requires unknown permission ${transition.required_permission}`);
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
const TRANSITIONS_BY_ACTION = new Set([
  ...TRANSITION_SEEDS.map((t) => t.action_code),
  'CANCEL',
]).size;

main()
  .then(async () => {
    await prisma.$disconnect();
  })
  .catch(async (error: unknown) => {
    console.error(error);
    await prisma.$disconnect();
    process.exitCode = 1;
  });
