import { apiFetch, apiFetchBlob, apiFetchForm } from './client';

import type { AccountProfile, AccountProfileUpdate } from '@aasb/contracts';

/** The caller is always the token's user; no id is accepted here. */
export async function getAccountProfile(): Promise<AccountProfile> {
  return (await apiFetch<{ data: AccountProfile }>('/account/profile')).data;
}

export async function updateAccountProfile(input: AccountProfileUpdate): Promise<AccountProfile> {
  return (await apiFetch<{ data: AccountProfile }>('/account/profile', { method: 'PATCH', body: input })).data;
}

export async function uploadAccountPhoto(file: File): Promise<AccountProfile> {
  const form = new FormData();
  form.append('file', file);
  return (await apiFetchForm<{ data: AccountProfile }>('/account/photo', form)).data;
}

export async function deleteAccountPhoto(): Promise<AccountProfile> {
  return (await apiFetch<{ data: AccountProfile }>('/account/photo', { method: 'DELETE' })).data;
}

export function getAccountPhoto(): Promise<Blob> {
  return apiFetchBlob('/account/photo');
}
