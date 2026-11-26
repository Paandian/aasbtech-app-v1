import { apiFetch } from './client';

import type { CasefileComment } from '@aasb/contracts';

export function listComments(casefileId: number): Promise<CasefileComment[]> {
  return apiFetch<{ data: CasefileComment[] }>(`/casefiles/${String(casefileId)}/comments`).then((body) => body.data);
}

export function createComment(casefileId: number, body: string): Promise<CasefileComment> {
  return apiFetch<{ data: CasefileComment }>(`/casefiles/${String(casefileId)}/comments`, {
    method: 'POST',
    body: { body },
  }).then((result) => result.data);
}

export function deleteComment(casefileId: number, commentId: number): Promise<void> {
  return apiFetch<void>(`/casefiles/${String(casefileId)}/comments/${String(commentId)}`, { method: 'DELETE' });
}
