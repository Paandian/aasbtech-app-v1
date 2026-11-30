import { apiFetch, apiFetchBlob, apiFetchBlobWithName } from './client';

import type {
  CasefileCreate,
  CasefileCreateResult,
  CasefileDetail,
  CasefileBulkAccept,
  CasefileBulkAcceptResult,
  CasefileFraudStatusResult,
  CasefileFraudStatusUpdate,
  CasefileNric,
  CasefileNricField,
  CasefilePatch,
  CasefileListing,
  CasefileListingDimension,
  CasefileSearchDetail,
  CasefileStats,
  CasefileSummary,
  CasefileTatAttention,
  CasefileTransfer,
  CasefileTransferResult,
  FraudStatus,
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
  adjuster_id?: number;
  vehicle_no?: string;
  reference?: string;
  archived?: boolean;
  fraud_status?: FraudStatus;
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
  if (filters.adjuster_id !== undefined) params.set('adjuster_id', String(filters.adjuster_id));
  if (filters.vehicle_no) params.set('vehicle_no', filters.vehicle_no);
  if (filters.reference) params.set('reference', filters.reference);
  if (filters.archived !== undefined) params.set('archived', String(filters.archived));
  if (filters.fraud_status) params.set('fraud_status', filters.fraud_status);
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

/** The caller's active assignments; the API adds the user filter from the token. */
export function listMyTasks(filters: CasefileFilters): Promise<CasefilePage> {
  const query = filterParams(filters, true).toString();
  return apiFetch<CasefilePage>(`/casefiles/my-tasks${query ? `?${query}` : ''}`);
}

/** Per-row bulk acceptance; the server resolves the action from each active assignment role. */
export async function bulkAcceptCasefiles(input: CasefileBulkAccept): Promise<CasefileBulkAcceptResult> {
  return (await apiFetch<{ data: CasefileBulkAcceptResult }>('/casefiles/bulk-accept', { method: 'POST', body: input }))
    .data;
}

/** The four Home queue signals in one call. */
export async function getCasefileStats(): Promise<CasefileStats> {
  return (await apiFetch<{ data: CasefileStats }>('/casefiles/stats')).data;
}

/** Bounded alert/overdue rows for Welcome; the counts come from `stats`. */
export async function getTatAttention(): Promise<CasefileTatAttention> {
  return (await apiFetch<{ data: CasefileTatAttention }>('/casefiles/tat-attention')).data;
}

/** Group counts for the Listing page. */
export async function getCasefileListing(dimension: CasefileListingDimension): Promise<CasefileListing> {
  return (await apiFetch<{ data: CasefileListing }>(`/casefiles/listing?group_by=${dimension}`)).data;
}

/** Detail-Search reads the whole tenant; the regular list keeps the caller's branch/assignment scope. */
export function searchCasefiles(filters: CasefileFilters): Promise<CasefilePage> {
  const query = filterParams(filters, true).toString();
  return apiFetch<CasefilePage>(`/casefiles/search${query ? `?${query}` : ''}`);
}

export async function searchCasefileDetail(id: number): Promise<CasefileSearchDetail> {
  const body = await apiFetch<{ data: CasefileSearchDetail }>(`/casefiles/search/${String(id)}`);
  return body.data;
}

/** Detail-Search Excel export in the V3 File Report layout. `pageOnly` limits it to the current page window. */
export function exportCasefiles(filters: CasefileFilters, pageOnly = false): Promise<Blob> {
  const params = filterParams(filters, pageOnly);
  if (pageOnly) params.set('page_only', 'true');
  const query = params.toString();
  return apiFetchBlob(`/casefiles/search/export${query ? `?${query}` : ''}`);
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

/** Audited Genuine / Suspected Fraud / Fraud change with a mandatory remark. */
export async function changeCasefileFraudStatus(
  id: number,
  input: CasefileFraudStatusUpdate,
): Promise<CasefileFraudStatusResult> {
  const body = await apiFetch<{ data: CasefileFraudStatusResult }>(`/casefiles/${String(id)}/fraud-status`, {
    method: 'PATCH',
    body: input,
  });
  return body.data;
}

export async function getCasefile(id: number): Promise<CasefileDetail> {
  const body = await apiFetch<{ data: CasefileDetail }>(`/casefiles/${String(id)}`);
  return body.data;
}

/** One field per call; the server decrypts it, audits the access and returns the plain value. */
export async function revealCasefileNric(id: number, field: CasefileNricField): Promise<CasefileNric> {
  const body = await apiFetch<{ data: CasefileNric }>(`/casefiles/${String(id)}/nric/reveal`, {
    method: 'POST',
    body: { field },
  });
  return body.data;
}

/** Fields only. The workflow position is changed through `/transitions`, never here. */
export function updateCasefile(id: number, patch: CasefilePatch): Promise<{ id: number; row_version: number }> {
  return apiFetch<{ data: { id: number; row_version: number } }>(`/casefiles/${String(id)}`, {
    method: 'PATCH',
    body: patch,
  }).then((body) => body.data);
}

/** The V3 acknowledgement letter, named after the vehicle (or claim number as a fallback). */
export async function downloadCasefileAcknowledgement(id: number): Promise<void> {
  const { blob, filename } = await apiFetchBlobWithName(`/casefiles/${String(id)}/acknowledgement.pdf`);
  const url = URL.createObjectURL(blob);
  const link = window.document.createElement('a');
  link.href = url;
  link.download = filename ?? `acknowledgement-${String(id)}.pdf`;
  link.rel = 'noopener';
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 0);
}
