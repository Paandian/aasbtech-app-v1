import { z } from 'zod';

import { IdSchema, IsoDateTimeSchema } from './common.js';

/**
 * The in-app bell feed. `notification.channel = BELL` rows are written by `queueUserNotification` alongside the email
 * outbox row, so the bell and email cannot diverge. The payload is template-specific; the client renders known codes and
 * falls back to the code for anything new.
 */
export const NotificationQuerySchema = z.strictObject({
  limit: z.coerce.number().int().min(1).max(50).default(20),
});
export type NotificationQuery = z.infer<typeof NotificationQuerySchema>;

export const NotificationSchema = z.object({
  id: IdSchema,
  template_code: z.string(),
  payload: z.unknown().nullable(),
  created_at: IsoDateTimeSchema,
  read_at: IsoDateTimeSchema.nullable(),
});
export type Notification = z.infer<typeof NotificationSchema>;

export const NotificationListSchema = z.object({
  data: z.array(NotificationSchema),
  unread: z.number().int().min(0),
});
export type NotificationList = z.infer<typeof NotificationListSchema>;

export const NotificationDeleteSchema = z.strictObject({
  ids: z.array(IdSchema).min(1).max(50),
});
export type NotificationDelete = z.infer<typeof NotificationDeleteSchema>;
