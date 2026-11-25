import { z } from 'zod';

import { IdSchema } from './common.js';

/** A person the caller may assign a file to. Deliberately small: this is a picker, not the user-admin record. */
export const AssigneeSchema = z.object({
  id: IdSchema,
  username: z.string(),
  full_name: z.string(),
});
export type Assignee = z.infer<typeof AssigneeSchema>;

/** A branch in the assign-branch dialog. */
export const BranchRefSchema = z.object({
  id: IdSchema,
  code: z.string(),
  name: z.string(),
});
export type BranchRef = z.infer<typeof BranchRefSchema>;
