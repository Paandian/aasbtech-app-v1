import { z } from 'zod';

/**
 * The permission vocabulary. This list is the single source for the API's route guards, the role bundles in
 * `prisma/seed.ts`, and the client's route table — the SRS's "roles become bundles of permissions" decision
 * (srs/05-rbac-matrix.md).
 */
export const PERMISSION_CODES = [
  'casefile.read.all',
  'casefile.read.branch',
  'casefile.read.assigned',
  'casefile.nric.read',
  'casefile.create',
  'casefile.update',
  'casefile.transition.investigate',
  'casefile.transition.edit',
  'casefile.transition.approve',
  'casefile.transition.format',
  'casefile.transition.invoice',
  'casefile.transition.dispatch',
  'casefile.transition.close',
  'casefile.cancel',
  'casefile.fraud.flag',
  'casefile.assign.branch',
  'casefile.assign.adjuster',
  'casefile.assign.editor',
  'casefile.assign.clerk',
  'casefile.transfer',
  'document.read',
  'document.upload',
  'document.delete',
  'claim.read.own',
  'claim.read.all',
  'claim.submit',
  'claim.review.manager',
  'claim.review.payroll_clerk',
  'claim.review.payroll_manager',
  'claim.pay',
  'claim.admin.override',
  'report.view',
  'report.export',
  'admin.users',
  'admin.masterdata',
  'admin.settings',
  'admin.jobs',
  'admin.audit',
  'integration.view',
  'integration.approve',
] as const;

export type PermissionCode = (typeof PERMISSION_CODES)[number];
export const PermissionCodeSchema = z.enum(PERMISSION_CODES);

export const PERMISSION_DESCRIPTIONS = {
  'casefile.read.all': 'Read every casefile in the tenant',
  'casefile.read.branch': "Read casefiles in the user's branches",
  'casefile.read.assigned': 'Read casefiles where the user is the active assignee',
  'casefile.nric.read': 'Reveal a sealed NRIC on a casefile the user may read (audited)',
  'casefile.create': 'Register a new casefile',
  'casefile.update': 'Edit casefile fields (never phase or work_state)',
  'casefile.transition.investigate': 'Accept an investigation and complete it',
  'casefile.transition.edit': 'Accept editing and complete it',
  'casefile.transition.approve': 'Hold, approve, re-investigate or re-edit a report',
  'casefile.transition.format': 'Accept formatting and complete it',
  'casefile.transition.invoice': 'Capture the invoice and finalise it',
  'casefile.transition.dispatch': 'Dispatch the file',
  'casefile.transition.close': 'Confirm dispatch or close the file',
  'casefile.cancel': 'Cancel a casefile with a reason',
  'casefile.fraud.flag': 'Change the Genuine / Suspected Fraud / Fraud status with a mandatory remark',
  'casefile.assign.branch': 'Assign the branch',
  'casefile.assign.adjuster': 'Accept a branch and assign the adjuster',
  'casefile.assign.editor': 'Assign the editor',
  'casefile.assign.clerk': 'Assign the formatting clerk',
  'casefile.transfer': 'Transfer an existing branch, adjuster or clerk assignment',
  'document.read': 'Download casefile documents',
  'document.upload': 'Upload casefile documents',
  'document.delete': 'Delete a casefile document',
  'claim.read.own': "Read the user's own monthly claim groups",
  'claim.read.all': 'Read every monthly claim group',
  'claim.submit': 'Submit an investigation claim and a monthly group',
  'claim.review.manager': 'Manager review of a monthly claim group',
  'claim.review.payroll_clerk': 'First payroll review of a monthly claim group',
  'claim.review.payroll_manager': 'Second payroll review of a monthly claim group',
  'claim.pay': 'Record and cancel payment receipts',
  'claim.admin.override': 'Force a monthly-claim transition with a recorded reason',
  'report.view': 'View reports and the report catalogue',
  'report.export': 'Start an asynchronous report export',
  'admin.users': 'Manage users, roles and assignments',
  'admin.masterdata': 'Manage branches, departments, insurers, handlers, TAT and lookups',
  'admin.settings': 'Read and write system settings',
  'admin.jobs': 'Run jobs and read job history',
  'admin.audit': 'Read the global audit log',
  'integration.view': 'View Merimen batches and rows',
  'integration.approve': 'Approve or reject a Merimen integration row',
} as const satisfies Record<PermissionCode, string>;

/** Role codes as stored in `db:roles`, lower case. The client never compares these; it checks permissions. */
export const ROLE_CODES = [
  'adjuster',
  'editor',
  'clerk',
  'branchclerk',
  'manager',
  'branchmanager',
  'director',
  'account',
  'admin',
  'super_admin',
  'payroll_clerk',
  'payroll_manager',
] as const;

export type RoleCode = (typeof ROLE_CODES)[number];
export const RoleCodeSchema = z.enum(ROLE_CODES);
