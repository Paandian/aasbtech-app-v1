import { apiFetch, apiFetchBlob } from './client';

import type { Document } from '@aasb/contracts';

export async function listDocuments(casefileId: number): Promise<Document[]> {
  const body = await apiFetch<{ data: Document[] }>(`/casefiles/${String(casefileId)}/documents`);
  return body.data;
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
