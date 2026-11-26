import { apiFetch } from './client';

import type { CasefileActivity } from '@aasb/contracts';

export function listActivity(casefileId: number, limit = 20): Promise<CasefileActivity[]> {
  return apiFetch<{ data: CasefileActivity[] }>(
    `/casefiles/${String(casefileId)}/activity?limit=${String(limit)}`,
  ).then((body) => body.data);
}
