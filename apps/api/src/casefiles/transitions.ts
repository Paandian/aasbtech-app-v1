import { createHash } from 'node:crypto';

import { AppError } from '../http/errors.js';
import { queueUserNotification } from '../notifications/queue.js';
import { casefileWhere, resolveCasefileScope } from '../scope/casefile-scope.js';

import { resolveCasefileFields } from './fields.js';
import { decideTransition, isBranchAcceptor, kualaLumpurDate } from './transition-rules.js';
import { ASSIGNMENT_ROLE_BY_ACTION } from './transition-rules.js';

import type { AuthContext } from '../auth/context.js';
import type { Prisma } from '../generated/prisma/client.js';
import type { PrismaClient } from '../generated/prisma/client.js';
import type { AvailableTransition, TransitionRequest, TransitionResponse } from '@aasb/contracts';

/**
 * The only write path for a casefile's workflow position. Everything happens in one transaction: the casefile update,
 * the assignment change, the event, and the idempotency record. A retry with the same key returns the first answer.
 */

const IDEMPOTENCY_TTL_MS = 24 * 60 * 60 * 1000;

/**
 * Stage changes that the file branch's managers and clerks need to see, even when they are not the next assignee.
 * The actor is included on purpose: someone who holds both an operational role and a branch role (common in tests and
 * small branches) must still get the bell entry when they act on their own file.
 */
const STAGE_NOTIFY_ACTIONS: ReadonlySet<string> = new Set([
  'ACCEPT_ASSIGNMENT',
  'COMPLETE_INVESTIGATION',
  'ACCEPT_EDITING',
  'COMPLETE_EDITING',
  'APPROVE_REPORT',
  'HOLD_APPROVAL',
  'REINVESTIGATE',
  'REEDIT',
  'ACCEPT_FORMATTING',
  'COMPLETE_FORMATTING',
  'INVOICE',
  'DISPATCH',
  'CONFIRM_DISPATCH',
  'CLOSE',
]);

async function notifyBranchStage(
  tx: Prisma.TransactionClient,
  input: {
    tenantId: bigint;
    casefileId: bigint;
    referenceNo: string;
    branchId: bigint | null;
    action: string;
    phase: string;
    state: string;
    eventCode: string;
  },
): Promise<void> {
  if (!STAGE_NOTIFY_ACTIONS.has(input.action)) return;

  const recipients = await tx.user.findMany({
    where: {
      tenant_id: input.tenantId,
      is_active: true,
      deleted_at: null,
      user_roles: { some: { role: { code: { in: ['branchmanager', 'branchclerk'] } } } },
      ...(input.branchId === null ? {} : { user_branches: { some: { branch_id: input.branchId } } }),
    },
    select: { id: true },
  });

  for (const recipient of recipients) {
    await queueUserNotification(tx, {
      tenantId: input.tenantId,
      userId: recipient.id,
      templateCode: 'CASEFILE_STAGE_CHANGED',
      payload: {
        casefile_id: Number(input.casefileId),
        reference_no: input.referenceNo,
        action: input.action,
        phase: input.phase,
        state: input.state,
        event: input.eventCode,
      },
    });
  }
}

type CasefileUpdateData = NonNullable<Parameters<PrismaClient['casefile']['updateMany']>[0]>['data'];

export type TransitionService = {
  available(auth: AuthContext, casefileId: bigint): Promise<AvailableTransition[]>;
  apply(
    auth: AuthContext,
    casefileId: bigint,
    request: TransitionRequest,
    idempotencyKey: string,
  ): Promise<TransitionResponse>;
};

export function createTransitionService(prisma: PrismaClient): TransitionService {
  const scopeFor = (auth: AuthContext, casefileId: bigint) => ({
    id: casefileId,
    tenant_id: auth.tenant_id,
    deleted_at: null,
    ...casefileWhere(resolveCasefileScope(auth), auth.user_id),
  });

  return {
    async available(auth, casefileId) {
      const casefile = await prisma.casefile.findFirst({
        where: scopeFor(auth, casefileId),
        select: { phase: true, work_state: true, workflow_definition_id: true },
      });
      if (!casefile) throw AppError.notFound('Casefile not found');

      const rows = await prisma.workflowTransition.findMany({
        where: {
          workflow_definition_id: casefile.workflow_definition_id,
          from_phase: casefile.phase,
          from_state: casefile.work_state,
        },
        orderBy: { action_code: 'asc' },
      });

      // Assignee-only steps are offered only to the active holder of that role; an admin cannot accept on their behalf.
      const liveAssignments = await prisma.casefileAssignment.findMany({
        where: { casefile_id: casefileId, ended_at: null },
        select: { role_type: true, user_id: true },
      });

      return rows
        .filter((row) => auth.permissions.includes(row.required_permission as never))
        .filter((row) => row.action_code !== 'BRANCH_ACCEPT' || isBranchAcceptor(auth))
        .filter(
          (row) =>
            !row.requires_assignee_role ||
            liveAssignments.some(
              (assignment) =>
                assignment.role_type === row.requires_assignee_role && assignment.user_id === auth.user_id,
            ),
        )
        .map((row) => ({
          action: row.action_code as AvailableTransition['action'],
          to_phase: row.to_phase as AvailableTransition['to_phase'],
          to_state: row.to_state as AvailableTransition['to_state'],
          requires_comment: row.requires_comment,
          requires_assignee_role: row.requires_assignee_role,
          requires_assignee:
            row.action_code !== 'ASSIGN_BRANCH' &&
            (row.action_code.startsWith('ASSIGN_') || row.action_code === 'BRANCH_ACCEPT'),
          assigns_role: ASSIGNMENT_ROLE_BY_ACTION[row.action_code as AvailableTransition['action']] ?? null,
        }));
    },

    async apply(auth, casefileId, request, idempotencyKey) {
      const endpoint = `POST /casefiles/${String(casefileId)}/transitions`;
      const requestHash = createHash('sha256').update(JSON.stringify(request)).digest('hex');

      const stored = await prisma.idempotencyKey.findUnique({
        where: { key_endpoint: { key: idempotencyKey, endpoint } },
      });

      if (stored && stored.expires_at > new Date()) {
        if (stored.request_hash !== requestHash) {
          throw new AppError('CONFLICT', 'This Idempotency-Key was already used with a different request.');
        }
        return stored.response as TransitionResponse;
      }

      // ASSIGN_BRANCH carries the record HQ is sending to the branch. Resolve it before the transaction so an invalid
      // department/insurer/classification/handler fails without writing anything.
      const assignFields =
        request.action === 'ASSIGN_BRANCH' && request.casefile
          ? await resolveCasefileFields(
              prisma,
              auth,
              { ...request.casefile, branch_id: request.branch_id ?? null },
              { enforceBranchScope: false },
            )
          : null;

      return prisma.$transaction(async (tx) => {
        const casefile = await tx.casefile.findFirst({
          where: scopeFor(auth, casefileId),
          select: {
            id: true,
            phase: true,
            work_state: true,
            row_version: true,
            workflow_definition_id: true,
            branch_id: true,
            reference_no: true,
            claim_no: true,
          },
        });
        if (!casefile) throw AppError.notFound('Casefile not found');

        const transition = await tx.workflowTransition.findFirst({
          where: {
            workflow_definition_id: casefile.workflow_definition_id,
            action_code: request.action,
            from_phase: casefile.phase,
            from_state: casefile.work_state,
          },
        });

        const liveAssignments = await tx.casefileAssignment.findMany({
          where: { casefile_id: casefileId, ended_at: null },
          select: { id: true, role_type: true, user_id: true },
        });

        // Keep the amounts being replaced in the event, because `casefile_claim` holds only the current claim.
        const existingClaim =
          request.action === 'COMPLETE_INVESTIGATION'
            ? await tx.casefileClaim.findUnique({ where: { casefile_id: casefileId } })
            : null;

        const decision = decideTransition({ auth, casefile, request, transition, liveAssignments });
        if (!decision.ok) throw new AppError(decision.error, decision.message);

        // Completing editing is an attestation that the edited report exists. Enforce it, not just a checkbox.
        if (request.action === 'COMPLETE_EDITING') {
          const editedReports = await tx.document.count({
            where: {
              tenant_id: auth.tenant_id,
              casefile_id: casefileId,
              section_code: 'EDITED',
              deleted_at: null,
            },
          });
          if (editedReports === 0) {
            throw AppError.businessRule('Upload the edited case report before completing editing.');
          }
        }

        // A branch-scoped caller may only accept the file into its own branch.
        if (
          request.action === 'BRANCH_ACCEPT' &&
          auth.branch_ids.length > 0 &&
          (casefile.branch_id === null || !auth.branch_ids.includes(casefile.branch_id))
        ) {
          throw AppError.forbidden('Only a member of the file branch can accept it');
        }

        if (decision.assign) {
          const assignee = await tx.user.findFirst({
            where: {
              id: decision.assign.user_id,
              tenant_id: auth.tenant_id,
              is_active: true,
              deleted_at: null,
            },
            select: {
              id: true,
              user_roles: { select: { role: { select: { code: true } } } },
              user_branches: { select: { branch_id: true } },
            },
          });
          if (!assignee) throw new AppError('BUSINESS_RULE_VIOLATION', 'That user is not active.');

          const roleCodes = new Set(assignee.user_roles.map((entry) => entry.role.code));
          const inFileBranch =
            casefile.branch_id !== null &&
            assignee.user_branches.some((entry) => entry.branch_id === casefile.branch_id);

          // The picker filters these too, but the API is the boundary. AASB assigns by role and branch, not just by
          // "has the permission to do the next action".
          if (request.action === 'BRANCH_ACCEPT') {
            if (!roleCodes.has('adjuster') || !inFileBranch) {
              throw new AppError('BUSINESS_RULE_VIOLATION', 'Choose an adjuster from the file branch.');
            }
          } else if (request.action === 'ASSIGN_CLERK') {
            if (!(roleCodes.has('branchclerk') || roleCodes.has('branchmanager')) || !inFileBranch) {
              throw new AppError(
                'BUSINESS_RULE_VIOLATION',
                'Choose a branch clerk or branch manager from the file branch.',
              );
            }
          } else if (request.action === 'ASSIGN_EDITOR') {
            const allowed = roleCodes.has('editor') || (roleCodes.has('branchmanager') && inFileBranch);
            if (!allowed) {
              throw new AppError(
                'BUSINESS_RULE_VIOLATION',
                'Choose an editor or a branch manager from the file branch.',
              );
            }
          }
        }

        const now = new Date();
        const businessDate = new Date(`${kualaLumpurDate(now)}T00:00:00.000Z`);

        const updates: CasefileUpdateData = {
          phase: decision.toPhase,
          work_state: decision.toState,
          row_version: { increment: 1 },
        };

        if (assignFields) {
          Object.assign(updates, assignFields.data);
        } else if (request.action === 'ASSIGN_BRANCH' && request.branch_id) {
          updates.branch_id = BigInt(request.branch_id);
        }
        if (request.action === 'INVOICE' && request.invoice) {
          updates.invoiced_at = businessDate;
          updates.invoice_no = request.invoice.invoice_no;
          updates.invoice_total = request.invoice.invoice_total;
          updates.invoice_fee_note = request.invoice.invoice_fee_note ?? null;
        }
        if (request.action === 'DISPATCH') updates.dispatched_at = businessDate;
        if (request.action === 'CONFIRM_DISPATCH' || request.action === 'CLOSE') {
          updates.closed_at = businessDate;
          updates.closed_by = auth.user_id;
        }
        if (request.action === 'CANCEL') {
          updates.cancelled_at = businessDate;
          updates.cancelled_by = auth.user_id;
          updates.cancel_reason = request.comment?.slice(0, 255) ?? null;
        }

        const changed = await tx.casefile.updateMany({
          where: { id: casefileId, row_version: casefile.row_version },
          data: updates,
        });
        if (changed.count === 0) throw AppError.staleVersion();

        if (decision.assign) {
          const role = decision.assign.role;
          await tx.casefileAssignment.updateMany({
            where: { casefile_id: casefileId, role_type: role, ended_at: null },
            data: { ended_at: now, end_reason: 'REASSIGNED', active_key: null },
          });
          await tx.casefileAssignment.create({
            data: {
              casefile_id: casefileId,
              role_type: role,
              user_id: decision.assign.user_id,
              branch_id: decision.assign.branch_id,
              assigned_by: auth.user_id,
              assigned_at: now,
              active_key: `${String(casefileId)}:${role}`,
            },
          });

          // The next person should see the file without opening email. The same producer feeds the email outbox.
          // Self-assignment still notifies: the user may assign themselves as editor/clerk and expects the bell entry.
          await queueUserNotification(tx, {
            tenantId: auth.tenant_id,
            userId: decision.assign.user_id,
            templateCode: 'CASEFILE_ASSIGNED',
            payload: {
              casefile_id: Number(casefileId),
              reference_no: casefile.reference_no ?? casefile.claim_no ?? `#${String(casefileId)}`,
              action: request.action,
              phase: decision.toPhase,
              state: decision.toState,
            },
          });
        }

        // A branch handoff is not a person assignment, so tell the branch managers and clerks who can accept it.
        if (request.action === 'ASSIGN_BRANCH' && request.branch_id) {
          const branchId = BigInt(request.branch_id);
          const recipients = await tx.user.findMany({
            where: {
              tenant_id: auth.tenant_id,
              is_active: true,
              deleted_at: null,
              id: { not: auth.user_id },
              user_branches: { some: { branch_id: branchId } },
              user_roles: { some: { role: { code: { in: ['branchmanager', 'branchclerk'] } } } },
            },
            select: { id: true },
          });

          for (const recipient of recipients) {
            await queueUserNotification(tx, {
              tenantId: auth.tenant_id,
              userId: recipient.id,
              templateCode: 'CASEFILE_BRANCH_ASSIGNED',
              payload: {
                casefile_id: Number(casefileId),
                reference_no: casefile.reference_no ?? casefile.claim_no ?? `#${String(casefileId)}`,
                branch_id: Number(branchId),
                action: request.action,
                phase: decision.toPhase,
                state: decision.toState,
              },
            });
          }
        }

        if (decision.stamp) {
          await tx.casefileAssignment.update({
            where: { id: decision.stamp.assignment_id },
            data: decision.stamp.field === 'accepted_at' ? { accepted_at: now } : { completed_at: now },
          });
        }

        if (decision.endAll) {
          await tx.casefileAssignment.updateMany({
            where: { casefile_id: casefileId, ended_at: null },
            data: { ended_at: now, end_reason: decision.endAll, active_key: null },
          });
        }

        if (request.action === 'COMPLETE_INVESTIGATION' && request.claim) {
          const amounts = {
            adjuster_id: auth.user_id,
            mileage: request.claim.mileage,
            additional: request.claim.additional,
            sd_stamps: request.claim.sd_stamps,
            medical_report: request.claim.medical_report,
            police_doc: request.claim.police_doc,
            jpj_doc: request.claim.jpj_doc,
            misc: request.claim.misc,
            typing: request.claim.typing,
          };
          await tx.casefileClaim.upsert({
            where: { casefile_id: casefileId },
            create: { casefile_id: casefileId, ...amounts, created_by: auth.user_id, created_at: now, updated_at: now },
            update: { ...amounts, updated_at: now },
          });
        }

        const previousClaim =
          existingClaim === null
            ? null
            : {
                adjuster_id: Number(existingClaim.adjuster_id),
                mileage: existingClaim.mileage.toFixed(2),
                additional: existingClaim.additional.toFixed(2),
                sd_stamps: existingClaim.sd_stamps.toFixed(2),
                medical_report: existingClaim.medical_report.toFixed(2),
                police_doc: existingClaim.police_doc.toFixed(2),
                jpj_doc: existingClaim.jpj_doc.toFixed(2),
                misc: existingClaim.misc.toFixed(2),
                typing: existingClaim.typing.toFixed(2),
              };

        const event = await tx.casefileEvent.create({
          data: {
            tenant_id: auth.tenant_id,
            casefile_id: casefileId,
            event_code: decision.eventCode,
            phase_from: casefile.phase,
            phase_to: decision.toPhase,
            state_from: casefile.work_state,
            state_to: decision.toState,
            actor_user_id: auth.user_id,
            source: 'API',
            payload: {
              action: request.action,
              ...(request.branch_id ? { branch_id: request.branch_id } : {}),
              ...(assignFields ? { fields: Object.keys(assignFields.data) } : {}),
              ...(request.comment ? { comment: request.comment } : {}),
              ...(request.claim ? { claim: request.claim } : {}),
              ...(previousClaim ? { previous_claim: previousClaim } : {}),
              ...(request.invoice ? { invoice: request.invoice } : {}),
              ...(request.action === 'COMPLETE_EDITING' ? { upload_confirmed: true } : {}),
            },
            correlation_id: idempotencyKey,
            occurred_at: now,
          },
        });

        await notifyBranchStage(tx, {
          tenantId: auth.tenant_id,
          casefileId,
          referenceNo: casefile.reference_no ?? casefile.claim_no ?? `#${String(casefileId)}`,
          branchId: casefile.branch_id,
          action: request.action,
          phase: decision.toPhase,
          state: decision.toState,
          eventCode: decision.eventCode,
        });

        const response: TransitionResponse = {
          data: {
            casefile: {
              id: Number(casefile.id),
              phase: decision.toPhase as TransitionResponse['data']['casefile']['phase'],
              work_state: decision.toState as TransitionResponse['data']['casefile']['work_state'],
              row_version: casefile.row_version + 1,
            },
            event: {
              id: Number(event.id),
              event_code: decision.eventCode,
              occurred_at: now.toISOString(),
            },
          },
        };

        await tx.idempotencyKey.create({
          data: {
            key: idempotencyKey,
            endpoint,
            user_id: auth.user_id,
            request_hash: requestHash,
            status_code: 200,
            response,
            expires_at: new Date(Date.now() + IDEMPOTENCY_TTL_MS),
          },
        });

        return response;
      });
    },
  };
}
