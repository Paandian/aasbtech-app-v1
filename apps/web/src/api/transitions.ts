import { apiFetch } from './client';

import type { AvailableTransition, TransitionRequest, TransitionResponse } from '@aasb/contracts';

export async function availableTransitions(casefileId: number): Promise<AvailableTransition[]> {
  const body = await apiFetch<{ data: AvailableTransition[] }>(`/casefiles/${String(casefileId)}/transitions`);
  return body.data;
}

/** One transition, one idempotency key. The caller generates the key so a retry cannot apply twice. */
export function applyTransition(
  casefileId: number,
  request: TransitionRequest,
  idempotencyKey: string,
): Promise<TransitionResponse> {
  return apiFetch<TransitionResponse>(`/casefiles/${String(casefileId)}/transitions`, {
    method: 'POST',
    body: request,
    headers: { 'idempotency-key': idempotencyKey },
  });
}
