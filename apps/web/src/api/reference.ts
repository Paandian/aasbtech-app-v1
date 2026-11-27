import { apiFetch } from './client';

import type { Assignee, BranchRef, DocumentTypeRef, MasterReference } from '@aasb/contracts';

export type AssignmentRole = 'BRANCH' | 'ADJUSTER' | 'EDITOR' | 'CLERK';

export async function listBranches(): Promise<BranchRef[]> {
  const body = await apiFetch<{ data: BranchRef[] }>('/reference/branches');
  return body.data;
}

export async function listAssignees(role: AssignmentRole, branchId: number | null = null): Promise<Assignee[]> {
  const suffix = branchId === null ? '' : `&branch_id=${String(branchId)}`;
  const body = await apiFetch<{ data: Assignee[] }>(`/reference/assignees?role=${role}${suffix}`);
  return body.data;
}

/** Detail-Search adjuster picker; available to any signed-in user. */
export async function listAdjusters(branchId: number): Promise<Assignee[]> {
  const body = await apiFetch<{ data: Assignee[] }>(`/reference/adjusters?branch_id=${String(branchId)}`);
  return body.data;
}

export async function listDocumentTypes(): Promise<DocumentTypeRef[]> {
  const body = await apiFetch<{ data: DocumentTypeRef[] }>('/reference/document-types');
  return body.data;
}

export async function getMasterReference(): Promise<MasterReference> {
  const body = await apiFetch<{ data: MasterReference }>('/reference/master');
  return body.data;
}
