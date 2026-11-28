import type { Prisma } from '../generated/prisma/client.js';

/**
 * Queue a user notification. The BELL row is the in-app feed (the bell/digest slice, P5-10, reads it); the EMAIL row
 * feeds the outbox worker. Every producer uses this module so the bell has exactly one source when it is built.
 */
export type UserNotification = {
  tenantId: bigint;
  userId: bigint;
  templateCode: string;
  payload: Prisma.InputJsonValue;
};

export async function queueUserNotification(tx: Prisma.TransactionClient, input: UserNotification): Promise<void> {
  const user = await tx.user.findUnique({ where: { id: input.userId }, select: { email: true } });

  const rows: Prisma.NotificationCreateManyInput[] = [
    {
      tenant_id: input.tenantId,
      user_id: input.userId,
      channel: 'BELL',
      template_code: input.templateCode,
      payload: input.payload,
    },
  ];
  if (user?.email) {
    rows.push({
      tenant_id: input.tenantId,
      user_id: input.userId,
      channel: 'EMAIL',
      template_code: input.templateCode,
      payload: input.payload,
    });
  }

  await tx.notification.createMany({ data: rows });
}
