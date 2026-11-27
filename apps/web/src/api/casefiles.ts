import { apiFetch, apiFetchBlob } from './client';

import type {
  CasefileCreate,
  CasefileCreateResult,
  CasefileDetail,
  CasefilePatch,
  CasefileStats,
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
  branch_id?: number;
  department_id?: number;
  file_classification_id?: number;
  insurer_id?: number;
  received_from?: string;
  received_to?: string;
  adjuster?: string;
  archived?: boolean;
  page?: number;
  page_size?: number;
  sort?: string;
};

function filterParams(filters: CasefileFilters, paging: boolean): URLSearchParams {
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
  if (filters.branch_id !== undefined) params.set('branch_id', String(filters.branch_id));
  if (filters.department_id !== undefined) params.set('department_id', String(filters.department_id));
  if (filters.file_classification_id !== undefined) {
    params.set('file_classification_id', String(filters.file_classification_id));
  }
  if (filters.insurer_id !== undefined) params.set('insurer_id', String(filters.insurer_id));
  if (filters.received_from) params.set('received_from', filters.received_from);
  if (filters.received_to) params.set('received_to', filters.received_to);
  if (filters.adjuster) params.set('adjuster', filters.adjuster);
  if (filters.archived !== undefined) params.set('archived', String(filters.archived));
  if (paging && filters.page) params.set('page', String(filters.page));
  if (paging && filters.page_size) params.set('page_size', String(filters.page_size));
  if (filters.sort) params.set('sort', filters.sort);

  return params;
}

/** The API rejects unknown filters, so only send keys that exist. Repeated `stage` becomes an array on the server. */
export function listCasefiles(filters: CasefileFilters): Promise<CasefilePage> {
  const query = filterParams(filters, true).toString();
  return apiFetch<CasefilePage>(`/casefiles${query ? `?${query}` : ''}`);
}

/** The four Home queue signals in one call. */
export async function getCasefileStats(): Promise<CasefileStats> {
  return (await apiFetch<{ data: CasefileStats }>('/casefiles/stats')).data;
}

/** Detail-Search export; the server applies the same scope and filters as the table. */
export function exportCasefiles(filters: CasefileFilters): Promise<Blob> {
  const query = filterParams(filters, false).toString();
  return apiFetchBlob(`/casefiles/export${query ? `?${query}` : ''}`);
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
