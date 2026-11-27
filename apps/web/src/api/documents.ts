import { apiFetch, apiFetchBlob, apiFetchForm } from './client';

import type { Document, DocumentSectionCode } from '@aasb/contracts';

export async function listDocuments(casefileId: number): Promise<Document[]> {
  const body = await apiFetch<{ data: Document[] }>(`/casefiles/${String(casefileId)}/documents`);
  return body.data;
}

export type UploadDocumentInput = {
  section_code: DocumentSectionCode;
  document_type_id: number | null;
  remark: string | null;
  file: File;
};

export async function uploadDocument(casefileId: number, input: UploadDocumentInput): Promise<Document> {
  const form = new FormData();
  form.set('section_code', input.section_code);
  if (input.document_type_id !== null) form.set('document_type_id', String(input.document_type_id));
  if (input.remark) form.set('remark', input.remark);
  form.set('file', input.file);

  const body = await apiFetchForm<{ data: Document }>(`/casefiles/${String(casefileId)}/documents`, form);
  return body.data;
}

export function deleteDocument(documentId: number): Promise<void> {
  return apiFetch<void>(`/documents/${String(documentId)}`, { method: 'DELETE' });
}

/** Fetches the bytes with the bearer token, then lets the browser save them under the original name. */
export async function downloadDocument(document: Document): Promise<void> {
  const blob = await apiFetchBlob(`/documents/${String(document.id)}/download`);
  const url = URL.createObjectURL(blob);
  const link = window.document.createElement('a');
  link.href = url;
  link.download = document.original_name;
  link.rel = 'noopener';
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 0);
}

/** Detail-Search final report: tenant-wide, FINAL section only. */
export async function downloadFinalReport(document: Document): Promise<void> {
  const blob = await apiFetchBlob(`/documents/${String(document.id)}/final-report-download`);
  const url = URL.createObjectURL(blob);
  const link = window.document.createElement('a');
  link.href = url;
  link.download = document.original_name;
  link.rel = 'noopener';
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 0);
}
