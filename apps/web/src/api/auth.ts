import { apiFetch } from './client';

import type { ResetPasswordRequest, SessionUser, SignInRequest, SignInResponse } from '@aasb/contracts';

/**
 * Every call here sets `retry: false`: a 401 from sign-in can mean "enter your second factor", and a 401 from forgot
 * or reset is a real answer. The generic retry-after-refresh belongs to ordinary data requests.
 */
export function signInRequest(input: SignInRequest): Promise<SignInResponse> {
  return apiFetch<SignInResponse>('/auth/signin', { method: 'POST', body: input, retry: false });
}

export function getSession(): Promise<SessionUser> {
  return apiFetch<SessionUser>('/auth/session');
}

export function logoutRequest(): Promise<void> {
  return apiFetch<void>('/auth/logout', { method: 'POST', retry: false });
}

export function forgotPassword(email: string, tenantSlug?: string): Promise<void> {
  return apiFetch<void>('/auth/password/forgot', {
    method: 'POST',
    body: tenantSlug ? { email, tenant_slug: tenantSlug } : { email },
    retry: false,
  });
}

export function resetPassword(input: ResetPasswordRequest): Promise<void> {
  return apiFetch<void>('/auth/password/reset', { method: 'POST', body: input, retry: false });
}
