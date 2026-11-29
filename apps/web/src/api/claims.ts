import { apiFetch, apiFetchBlob, apiFetchForm } from './client';

import type {
  CancelReceiptRequest,
  ClaimAttachment,
  ClaimAttachmentKind,
  ClaimBookkeeping,
  ClaimBookkeepingQuery,
  ClaimCounts,
  ClaimCreate,
  ClaimCreateResult,
  ClaimGroupDetail,
  ClaimGroupStatus,
  ClaimGroupSummary,
  ClaimHistoryPurgeResult,
  ClaimHoldRelease,
  ClaimHoldRequest,
  ClaimLineTransferRequest,
  ClaimLineTransferResult,
  ClaimMessage,
  ClaimMessageCreate,
  ClaimNote,
  ClaimNoteCreate,
  ClaimReceipt,
  ClaimRowVersionResult,
  ClaimCasefileLookup,
  ClaimSectionAUpdate,
  ClaimSectionBFullRow,
  ClaimSectionBRow,
  ClaimSectionCFullRow,
  ClaimSectionCRow,
  ClaimTransitionOption,
  ClaimTransitionRequest,
  ClaimTransitionResult,
  RecordReceiptRequest,
} from '@aasb/contracts';

export type ClaimPage = {
  data: ClaimGroupSummary[];
  meta: { page: number; page_size: number; total: number };
  counts: ClaimCounts;
};

export type ClaimFilters = {
  month?: string;
  view?: 'all' | 'active' | 'current' | 'pending' | 'paid' | 'rejected';
  status?: ClaimGroupStatus | ClaimGroupStatus[];
  adjuster_id?: number;
  branch_id?: number;
  search?: string;
  page?: number;
  page_size?: number;
};

function queryString(filters: ClaimFilters): string {
  const params = new URLSearchParams();
  if (filters.month) params.set('month', filters.month);
  if (filters.view) params.set('view', filters.view);
  if (filters.status !== undefined) {
    for (const status of Array.isArray(filters.status) ? filters.status : [filters.status]) {
      params.append('status', status);
    }
  }
  if (filters.adjuster_id !== undefined) params.set('adjuster_id', String(filters.adjuster_id));
  if (filters.branch_id !== undefined) params.set('branch_id', String(filters.branch_id));
  if (filters.search) params.set('search', filters.search);
  if (filters.page !== undefined) params.set('page', String(filters.page));
  if (filters.page_size !== undefined) params.set('page_size', String(filters.page_size));
  return params.toString();
}

export function listClaims(filters: ClaimFilters = {}): Promise<ClaimPage> {
  const query = queryString(filters);
  return apiFetch<ClaimPage>(`/claims${query ? `?${query}` : ''}`);
}

export async function getClaim(id: number): Promise<ClaimGroupDetail> {
  const body = await apiFetch<{ data: ClaimGroupDetail }>(`/claims/${String(id)}`);
  return body.data;
}

export function createClaim(input: ClaimCreate): Promise<ClaimCreateResult> {
  return apiFetch<{ data: ClaimCreateResult }>('/claims', { method: 'POST', body: input }).then((body) => body.data);
}

export async function claimTransitions(id: number): Promise<ClaimTransitionOption[]> {
  const body = await apiFetch<{ data: ClaimTransitionOption[] }>(`/claims/${String(id)}/transitions`);
  return body.data;
}

export function transitionClaim(id: number, input: ClaimTransitionRequest): Promise<ClaimTransitionResult> {
  return apiFetch<{ data: ClaimTransitionResult }>(`/claims/${String(id)}/transitions`, {
    method: 'POST',
    body: input,
  }).then((body) => body.data);
}

export async function replaceClaimSectionB(id: number, rows: ClaimSectionBRow[]): Promise<ClaimRowVersionResult> {
  return apiFetch<{ data: ClaimRowVersionResult }>(`/claims/${String(id)}/section-b`, {
    method: 'PUT',
    body: { rows },
  }).then((body) => body.data);
}

export function replaceClaimSectionA(id: number, input: ClaimSectionAUpdate): Promise<ClaimRowVersionResult> {
  return apiFetch<{ data: ClaimRowVersionResult }>(`/claims/${String(id)}/section-a`, {
    method: 'PUT',
    body: input,
  }).then((body) => body.data);
}

export function replaceClaimSectionBFull(id: number, rows: ClaimSectionBFullRow[]): Promise<ClaimRowVersionResult> {
  return apiFetch<{ data: ClaimRowVersionResult }>(`/claims/${String(id)}/section-b/full`, {
    method: 'PUT',
    body: { rows },
  }).then((body) => body.data);
}

export function replaceClaimSectionCFull(id: number, rows: ClaimSectionCFullRow[]): Promise<ClaimRowVersionResult> {
  return apiFetch<{ data: ClaimRowVersionResult }>(`/claims/${String(id)}/section-c/full`, {
    method: 'PUT',
    body: { rows },
  }).then((body) => body.data);
}

export async function lookupClaimCasefile(casefileId: number): Promise<ClaimCasefileLookup> {
  const body = await apiFetch<{ data: ClaimCasefileLookup }>(`/claims/casefile/${String(casefileId)}`);
  return body.data;
}

/** Super-admin history purge. The literal DELETE confirmation is required by the API. */
export async function purgeClaimHistory(before: string, confirm: string): Promise<ClaimHistoryPurgeResult> {
  const body = await apiFetch<{ data: ClaimHistoryPurgeResult }>('/claims/history/purge', {
    method: 'POST',
    body: { before, confirm },
  });
  return body.data;
}

export function replaceClaimSectionC(id: number, rows: ClaimSectionCRow[]): Promise<ClaimRowVersionResult> {
  return apiFetch<{ data: ClaimRowVersionResult }>(`/claims/${String(id)}/section-c`, {
    method: 'PUT',
    body: { rows },
  }).then((body) => body.data);
}

export function addClaimNote(id: number, input: ClaimNoteCreate): Promise<ClaimNote> {
  return apiFetch<{ data: ClaimNote }>(`/claims/${String(id)}/notes`, { method: 'POST', body: input }).then(
    (body) => body.data,
  );
}

export function addClaimMessage(id: number, input: ClaimMessageCreate): Promise<ClaimMessage> {
  return apiFetch<{ data: ClaimMessage }>(`/claims/${String(id)}/messages`, { method: 'POST', body: input }).then(
    (body) => body.data,
  );
}

export function transferClaimLines(id: number, input: ClaimLineTransferRequest): Promise<ClaimLineTransferResult> {
  return apiFetch<{ data: ClaimLineTransferResult }>(`/claims/${String(id)}/transfer-lines`, {
    method: 'POST',
    body: input,
  }).then((body) => body.data);
}

export type UploadClaimAttachmentInput = {
  kind: ClaimAttachmentKind;
  category: string | null;
  line_id: number | null;
  file: File;
};

export function uploadClaimAttachment(id: number, input: UploadClaimAttachmentInput): Promise<ClaimAttachment> {
  const form = new FormData();
  form.set('kind', input.kind);
  if (input.category) form.set('category', input.category);
  if (input.line_id !== null) form.set('line_id', String(input.line_id));
  form.set('file', input.file);
  return apiFetchForm<{ data: ClaimAttachment }>(`/claims/${String(id)}/attachments`, form).then((body) => body.data);
}

export function deleteClaimAttachment(id: number, attachmentId: number): Promise<void> {
  return apiFetch<void>(`/claims/${String(id)}/attachments/${String(attachmentId)}`, { method: 'DELETE' });
}

export async function downloadClaimAttachment(groupId: number, attachment: ClaimAttachment): Promise<void> {
  const blob = await apiFetchBlob(`/claims/${String(groupId)}/attachments/${String(attachment.id)}/download`);
  const url = URL.createObjectURL(blob);
  const link = window.document.createElement('a');
  link.href = url;
  link.download = attachment.original_name;
  link.rel = 'noopener';
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 0);
}

export async function downloadClaimReport(groupId: number, fileName: string): Promise<void> {
  const blob = await apiFetchBlob(`/claims/${String(groupId)}/report.pdf`);
  const url = URL.createObjectURL(blob);
  const link = window.document.createElement('a');
  link.href = url;
  link.download = fileName;
  link.rel = 'noopener';
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 0);
}

export function setClaimHold(id: number, input: ClaimHoldRequest): Promise<ClaimRowVersionResult> {
  return apiFetch<{ data: ClaimRowVersionResult }>(`/claims/${String(id)}/hold`, { method: 'POST', body: input }).then(
    (body) => body.data,
  );
}

export function releaseClaimHold(id: number, input: ClaimHoldRelease): Promise<ClaimRowVersionResult> {
  return apiFetch<{ data: ClaimRowVersionResult }>(`/claims/${String(id)}/hold/release`, {
    method: 'POST',
    body: input,
  }).then((body) => body.data);
}

export function recordClaimReceipt(id: number, input: RecordReceiptRequest): Promise<ClaimReceipt> {
  return apiFetch<{ data: ClaimReceipt }>(`/claims/${String(id)}/receipts`, {
    method: 'POST',
    body: input,
  }).then((body) => body.data);
}

export function cancelClaimReceipt(id: number, receiptId: number, input: CancelReceiptRequest): Promise<ClaimReceipt> {
  return apiFetch<{ data: ClaimReceipt }>(`/claims/${String(id)}/receipts/${String(receiptId)}/cancel`, {
    method: 'POST',
    body: input,
  }).then((body) => body.data);
}

export type ClaimAdjuster = { id: number; name: string };

export async function listClaimAdjusters(branchId?: number): Promise<ClaimAdjuster[]> {
  const query = branchId === undefined ? '' : `?branch_id=${String(branchId)}`;
  const body = await apiFetch<{ data: ClaimAdjuster[] }>(`/claims/adjusters${query}`);
  return body.data;
}

export type BookkeepingFilters = {
  view?: ClaimBookkeepingQuery['view'];
  month_from?: string;
  month_to?: string;
  adjuster_id?: number;
  branch_id?: number;
  search?: string;
  page?: number;
  page_size?: number;
};

function bookkeepingQuery(filters: BookkeepingFilters, paging = true): string {
  const params = new URLSearchParams();
  if (filters.view) params.set('view', filters.view);
  if (filters.month_from) params.set('month_from', filters.month_from);
  if (filters.month_to) params.set('month_to', filters.month_to);
  if (filters.adjuster_id !== undefined) params.set('adjuster_id', String(filters.adjuster_id));
  if (filters.branch_id !== undefined) params.set('branch_id', String(filters.branch_id));
  if (filters.search) params.set('search', filters.search);
  if (paging && filters.page !== undefined) params.set('page', String(filters.page));
  if (paging && filters.page_size !== undefined) params.set('page_size', String(filters.page_size));
  return params.toString();
}

export function listBookkeeping(filters: BookkeepingFilters = {}): Promise<ClaimBookkeeping> {
  const query = bookkeepingQuery(filters);
  return apiFetch<ClaimBookkeeping>(`/claims/bookkeeping${query ? `?${query}` : ''}`);
}

export async function downloadBookkeepingExport(
  format: 'csv' | 'pdf',
  filters: BookkeepingFilters = {},
): Promise<void> {
  const query = bookkeepingQuery(filters, false);
  const blob = await apiFetchBlob(`/claims/bookkeeping.${format}${query ? `?${query}` : ''}`);
  const url = URL.createObjectURL(blob);
  const link = window.document.createElement('a');
  link.href = url;
  link.download = `Claims_Bookkeeping_${filters.month_from ?? 'all'}_${filters.month_to ?? 'all'}.${format}`;
  link.rel = 'noopener';
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 0);
}
