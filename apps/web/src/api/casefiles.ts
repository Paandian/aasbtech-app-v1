import { apiFetch } from './client';

import type {
  CasefileCreate,
  CasefileCreateResult,
  CasefileDetail,
  CasefilePatch,
  CasefileSummary,
  CasefileTransfer,
  CasefileTransferResult,
  LegacyStageCode,
  PhaseCode,
} from '@aasb/contracts';

export type CasefilePage = {
  data: CasefileSummary[];
  meta: { page: number; page_size: number; total: number };
};

export type CasefileFilters = {
  q?: string;
  phase?: PhaseCode | PhaseCode[];
  stage?: LegacyStageCode | LegacyStageCode[];
  archived?: boolean;
  page?: number;
  page_size?: number;
  sort?: string;
};

/** The API rejects unknown filters, so only send keys that exist. Repeated `stage` becomes an array on the server. */
export function listCasefiles(filters: CasefileFilters): Promise<CasefilePage> {
  const params = new URLSearchParams();

  if (filters.q) params.set('q', filters.q);
  if (filters.phase !== undefined) {
    const list = Array.isArray(filters.phase) ? filters.phase : [filters.phase];
    for (const value of list) params.append('phase', value);
  }
  if (filters.stage !== undefined) {
    const list = Array.isArray(filters.stage) ? filters.stage : [filters.stage];
    for (const value of list) params.append('stage', value);
  }
  if (filters.archived !== undefined) params.set('archived', String(filters.archived));
  if (filters.page) params.set('page', String(filters.page));
  if (filters.page_size) params.set('page_size', String(filters.page_size));
  if (filters.sort) params.set('sort', filters.sort);

  const query = params.toString();
  return apiFetch<CasefilePage>(`/casefiles${query ? `?${query}` : ''}`);
}

/** The V3 Add Case path. Password/phase are absent by contract: the server fixes INTAKE/UNASSIGNED and writes REGISTERED. */
export async function createCasefile(input: CasefileCreate): Promise<CasefileCreateResult> {
  const body = await apiFetch<{ data: CasefileCreateResult }>('/casefiles', { method: 'POST', body: input });
  return body.data;
}

/** Adjuster/clerk transfer. The branch and workflow position do not change. */
export async function transferCasefile(id: number, input: CasefileTransfer): Promise<CasefileTransferResult> {
  const body = await apiFetch<{ data: CasefileTransferResult }>(`/casefiles/${String(id)}/transfers`, {
    method: 'POST',
    body: input,
  });
  return body.data;
}

export async function getCasefile(id: number): Promise<CasefileDetail> {
  const body = await apiFetch<{ data: CasefileDetail }>(`/casefiles/${String(id)}`);
  return body.data;
}

/** Fields only. The workflow position is changed through `/transitions`, never here. */
export function updateCasefile(id: number, patch: CasefilePatch): Promise<{ id: number; row_version: number }> {
  return apiFetch<{ data: { id: number; row_version: number } }>(`/casefiles/${String(id)}`, {
    method: 'PATCH',
    body: patch,
  }).then((body) => body.data);
}
