import type { Prisma } from '../generated/prisma/client.js';

/** A targeted correction message, queued for the in-app bell and (when the recipient has an email) the outbox. */
export const CLAIM_MESSAGE_TEMPLATE = 'CLAIM_MESSAGE';

/** A claim message may be sent to the adjuster or to anyone who reviews claims. */
export const CLAIM_REVIEWER_PERMISSIONS = [
  'claim.review.manager',
  'claim.review.payroll_clerk',
  'claim.review.payroll_manager',
  'claim.read.all',
] as const;

export type ClaimMessageDraft = {
  tenantId: bigint;
  groupId: bigint;
  groupMonth: string;
  fromUserId: bigint;
  toUserId: bigint;
  section: 'B' | 'C' | null;
  lineId: bigint | null;
  body: string;
};

const PREVIEW_LIMIT = 280;

/** Writes the message and its two notifications in the caller's transaction, so neither can land alone. */
export async function createClaimMessage(tx: Prisma.TransactionClient, draft: ClaimMessageDraft): Promise<bigint> {
  const message = await tx.claimMessage.create({
    data: {
      tenant_id: draft.tenantId,
      group_id: draft.groupId,
      from_user_id: draft.fromUserId,
      to_user_id: draft.toUserId,
      section: draft.section,
      line_id: draft.lineId,
      body: draft.body,
    },
    select: { id: true },
  });

  const recipient = await tx.user.findUnique({
    where: { id: draft.toUserId },
    select: { email: true },
  });

  const payload = {
    group_id: Number(draft.groupId),
    month: draft.groupMonth,
    from_user_id: Number(draft.fromUserId),
    section: draft.section,
    body: draft.body.length > PREVIEW_LIMIT ? `${draft.body.slice(0, PREVIEW_LIMIT)}…` : draft.body,
  };
  const rows: Prisma.NotificationCreateManyInput[] = [
    {
      tenant_id: draft.tenantId,
      user_id: draft.toUserId,
      channel: 'BELL',
      template_code: CLAIM_MESSAGE_TEMPLATE,
      payload,
    },
  ];
  if (recipient?.email) {
    rows.push({
      tenant_id: draft.tenantId,
      user_id: draft.toUserId,
      channel: 'EMAIL',
      template_code: CLAIM_MESSAGE_TEMPLATE,
      payload,
    });
  }

  await tx.notification.createMany({ data: rows });
  return message.id;
}
