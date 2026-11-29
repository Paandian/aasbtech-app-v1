import { apiFetch, apiFetchBlob } from './client';

import type { ReportCatalogue, ReportCode, ReportQuery, ReportResult } from '@aasb/contracts';

function queryString(filters: ReportQuery): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(filters)) {
    if (value === undefined || value === '') continue;
    params.set(key, String(value));
  }
  return params.toString();
}

export async function listReports(): Promise<ReportCatalogue> {
  return apiFetch<ReportCatalogue>('/reports');
}

export function runReport(code: ReportCode, filters: ReportQuery): Promise<ReportResult> {
  const query = queryString(filters);
  return apiFetch<ReportResult>(`/reports/${code}${query ? `?${query}` : ''}`);
}

export async function downloadReport(code: ReportCode, filters: ReportQuery, fileName: string): Promise<void> {
  const query = queryString(filters);
  const blob = await apiFetchBlob(`/reports/${code}/export.xlsx${query ? `?${query}` : ''}`);
  const url = URL.createObjectURL(blob);
  const link = window.document.createElement('a');
  link.href = url;
  link.download = fileName;
  link.rel = 'noopener';
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 0);
}
