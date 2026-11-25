import { apiFetch } from './client';

import type { Assignee, BranchRef } from '@aasb/contracts';

export type AssignmentRole = 'BRANCH' | 'ADJUSTER' | 'EDITOR' | 'CLERK';

export async function listBranches(): Promise<BranchRef[]> {
  const body = await apiFetch<{ data: BranchRef[] }>('/reference/branches');
  return body.data;
}

export async function listAssignees(role: AssignmentRole): Promise<Assignee[]> {
  const body = await apiFetch<{ data: Assignee[] }>(`/reference/assignees?role=${role}`);
  return body.data;
}
