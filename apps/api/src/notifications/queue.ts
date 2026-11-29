import type { Prisma } from '../generated/prisma/client.js';

/**
 * Queue a user notification. The BELL row is the in-app feed the header bell reads; the EMAIL row feeds the outbox
 * worker. Every producer uses this module so the bell has exactly one source. The tenant setting can stop both rows.
 */
export type UserNotification = {
  tenantId: bigint;
  userId: bigint;
  templateCode: string;
  payload: Prisma.InputJsonValue;
};

export async function queueUserNotification(tx: Prisma.TransactionClient, input: UserNotification): Promise<void> {
  const enabled = await tx.setting.findFirst({
    where: { tenant_id: input.tenantId, key: 'notifications.enabled' },
    select: { value: true },
  });
  if (enabled?.value === false) return;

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
