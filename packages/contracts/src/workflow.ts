import { z } from 'zod';

/**
 * The BI workflow definition as code. The database holds the same values (`workflow_phase`, `workflow_transition`);
 * this file is what the API validates against and what the seed reads, so the two cannot drift.
 *
 * Source: srs/10-workflow-redesign-proposal.md (phase/work_state model and the 18-code mapping),
 * srs/04-workflow-state-machine.md (the 23 legacy actions).
 */

export const PHASES = [
  { code: 'INTAKE', name_en: 'Intake', sort_order: 10, is_terminal: false, is_archived: false },
  { code: 'INVESTIGATION', name_en: 'Investigation', sort_order: 20, is_terminal: false, is_archived: false },
  { code: 'EDITING', name_en: 'Editing', sort_order: 30, is_terminal: false, is_archived: false },
  { code: 'APPROVAL', name_en: 'Approval', sort_order: 40, is_terminal: false, is_archived: false },
  { code: 'FORMATTING', name_en: 'Formatting', sort_order: 50, is_terminal: false, is_archived: false },
  { code: 'INVOICING', name_en: 'Invoicing', sort_order: 60, is_terminal: false, is_archived: false },
  { code: 'DISPATCH', name_en: 'Dispatch', sort_order: 70, is_terminal: false, is_archived: false },
  { code: 'CLOSED', name_en: 'Closed', sort_order: 80, is_terminal: true, is_archived: true },
  { code: 'CANCELLED', name_en: 'Cancelled', sort_order: 90, is_terminal: true, is_archived: true },
] as const;

export type PhaseCode = (typeof PHASES)[number]['code'];
export const PhaseCodeSchema = z.enum(PHASES.map((phase) => phase.code) as [PhaseCode, ...PhaseCode[]]);

export const WORK_STATE_CODES = [
  'UNASSIGNED',
  'ASSIGNED',
  'WAITING',
  'IN_PROGRESS',
  'ON_HOLD',
  'READY',
  'DONE',
] as const;

export type WorkStateCode = (typeof WORK_STATE_CODES)[number];
export const WorkStateCodeSchema = z.enum(WORK_STATE_CODES);

/** The 20 action codes accepted by `POST /casefiles/:id/transitions`. */
export const CASE_ACTION_CODES = [
  'APPLY_DOCUMENT',
  'ASSIGN_BRANCH',
  'BRANCH_ACCEPT',
  'ACCEPT_ASSIGNMENT',
  'COMPLETE_INVESTIGATION',
  'ASSIGN_EDITOR',
  'ACCEPT_EDITING',
  'COMPLETE_EDITING',
  'HOLD_APPROVAL',
  'APPROVE_REPORT',
  'REINVESTIGATE',
  'REEDIT',
  'ASSIGN_CLERK',
  'ACCEPT_FORMATTING',
  'COMPLETE_FORMATTING',
  'INVOICE',
  'DISPATCH',
  'CONFIRM_DISPATCH',
  'CLOSE',
  'CANCEL',
] as const;

export type CaseActionCode = (typeof CASE_ACTION_CODES)[number];
export const CaseActionCodeSchema = z.enum(CASE_ACTION_CODES);

/** Assignment roles. Transfers end one holder and open another; nothing is overwritten. */
export const ASSIGNMENT_ROLE_CODES = ['BRANCH', 'ADJUSTER', 'EDITOR', 'CLERK'] as const;
export type AssignmentRoleCode = (typeof ASSIGNMENT_ROLE_CODES)[number];
export const AssignmentRoleCodeSchema = z.enum(ASSIGNMENT_ROLE_CODES);

export const ASSIGNMENT_END_REASONS = ['TRANSFERRED', 'REASSIGNED', 'CANCELLED', 'COMPLETED', 'MIGRATED'] as const;
export type AssignmentEndReason = (typeof ASSIGNMENT_END_REASONS)[number];
export const AssignmentEndReasonSchema = z.enum(ASSIGNMENT_END_REASONS);

/** The 18 legacy stage codes. Kept so labels, exports and the migration bijection stay identical. */
export const LEGACY_STAGES = [
  'NEW',
  'PEND',
  'BRAC',
  'ADAC',
  'INVE',
  'PEDI',
  'EDAC',
  'EDI',
  'PAPP',
  'HOLD',
  'PFORM',
  'CLERK',
  'FOIN',
  'INFI',
  'DISP',
  'PDISP',
  'CLO',
  'CANC',
] as const;

export type LegacyStageCode = (typeof LEGACY_STAGES)[number];
export const LegacyStageCodeSchema = z.enum(LEGACY_STAGES);

/**
 * Reversible mapping. `legacyStageFor(migrate(stage)) === stage` for all 18 codes — gate G4 turns this into a SQL check
 * over 45k rows.
 */
export const LEGACY_STAGE_MAP = {
  NEW: { phase: 'INTAKE', work_state: 'UNASSIGNED' },
  PEND: { phase: 'INTAKE', work_state: 'WAITING' },
  BRAC: { phase: 'INTAKE', work_state: 'ASSIGNED' },
  ADAC: { phase: 'INVESTIGATION', work_state: 'ASSIGNED' },
  INVE: { phase: 'INVESTIGATION', work_state: 'IN_PROGRESS' },
  PEDI: { phase: 'EDITING', work_state: 'UNASSIGNED' },
  EDAC: { phase: 'EDITING', work_state: 'ASSIGNED' },
  EDI: { phase: 'EDITING', work_state: 'IN_PROGRESS' },
  PAPP: { phase: 'APPROVAL', work_state: 'IN_PROGRESS' },
  HOLD: { phase: 'APPROVAL', work_state: 'ON_HOLD' },
  PFORM: { phase: 'FORMATTING', work_state: 'UNASSIGNED' },
  CLERK: { phase: 'FORMATTING', work_state: 'ASSIGNED' },
  FOIN: { phase: 'FORMATTING', work_state: 'IN_PROGRESS' },
  INFI: { phase: 'INVOICING', work_state: 'IN_PROGRESS' },
  DISP: { phase: 'DISPATCH', work_state: 'READY' },
  PDISP: { phase: 'DISPATCH', work_state: 'IN_PROGRESS' },
  CLO: { phase: 'CLOSED', work_state: 'DONE' },
  CANC: { phase: 'CANCELLED', work_state: 'DONE' },
} as const satisfies Record<LegacyStageCode, { phase: PhaseCode; work_state: WorkStateCode }>;

const STAGE_BY_POSITION = new Map<string, LegacyStageCode>(
  LEGACY_STAGES.map((stage) => {
    const { phase, work_state } = LEGACY_STAGE_MAP[stage];
    return [`${phase}:${work_state}`, stage];
  }),
);

/** Inverse of LEGACY_STAGE_MAP. Returns null for a position that has no legacy code (only possible for a new phase). */
export function legacyStageFor(phase: string, workState: string): LegacyStageCode | null {
  return STAGE_BY_POSITION.get(`${phase}:${workState}`) ?? null;
}
