import { AppError } from '../http/errors.js';

import type { AuthContext } from '../auth/context.js';
import type { PrismaClient } from '../generated/prisma/client.js';
import type { NotificationList } from '@aasb/contracts';

/**
 * The signed-in user's in-app bell. Only `BELL` rows are readable here; email rows belong to the outbox worker.
 * Read state is per notification (`read_at`), and the feed is always scoped to the caller in the SQL.
 */
export type NotificationService = {
  list(auth: AuthContext, limit: number): Promise<NotificationList>;
  markRead(auth: AuthContext, id: bigint): Promise<void>;
  markAllRead(auth: AuthContext): Promise<number>;
  delete(auth: AuthContext, id: bigint): Promise<void>;
  deleteMany(auth: AuthContext, ids: readonly bigint[]): Promise<number>;
};

export function createNotificationService(prisma: PrismaClient): NotificationService {
  const scope = (auth: AuthContext) => ({
    tenant_id: auth.tenant_id,
    user_id: auth.user_id,
    channel: 'BELL',
  });

  return {
    async list(auth, limit) {
      const [rows, unread] = await Promise.all([
        prisma.notification.findMany({
          where: scope(auth),
          orderBy: { created_at: 'desc' },
          take: limit,
          select: {
            id: true,
            template_code: true,
            payload: true,
            created_at: true,
            read_at: true,
          },
        }),
        prisma.notification.count({
          where: { ...scope(auth), read_at: null },
        }),
      ]);

      return {
        data: rows.map((row) => ({
          id: Number(row.id),
          template_code: row.template_code,
          payload: row.payload,
          created_at: row.created_at.toISOString(),
          read_at: row.read_at?.toISOString() ?? null,
        })),
        unread,
      };
    },

    async markRead(auth, id) {
      const updated = await prisma.notification.updateMany({
        where: { ...scope(auth), id },
        data: { read_at: new Date(), status: 'READ' },
      });
      if (updated.count === 0) throw AppError.notFound('Notification not found');
    },

    async markAllRead(auth) {
      const updated = await prisma.notification.updateMany({
        where: { ...scope(auth), read_at: null },
        data: { read_at: new Date(), status: 'READ' },
      });
      return updated.count;
    },

    async delete(auth, id) {
      const deleted = await prisma.notification.deleteMany({
        where: { ...scope(auth), id },
      });
      if (deleted.count === 0) throw AppError.notFound('Notification not found');
    },

    async deleteMany(auth, ids) {
      if (ids.length === 0) return 0;
      const deleted = await prisma.notification.deleteMany({
        where: { ...scope(auth), id: { in: [...ids] } },
      });
      return deleted.count;
    },
  };
}
