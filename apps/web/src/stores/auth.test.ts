import { createPinia, setActivePinia } from 'pinia';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const api = vi.hoisted(() => ({
  signInRequest: vi.fn(),
  getSession: vi.fn(),
  logoutRequest: vi.fn(),
}));

const client = vi.hoisted(() => ({
  setAccessToken: vi.fn(),
  refreshAccessToken: vi.fn(),
}));

vi.mock('../api/auth', () => api);
vi.mock('../api/client', async () => {
  const actual = await vi.importActual<Record<string, unknown>>('../api/client');
  return { ...actual, setAccessToken: client.setAccessToken, refreshAccessToken: client.refreshAccessToken };
});

import { ApiError } from '../api/client';

import { useAuthStore } from './auth';

import type { SessionUser } from '@aasb/contracts';

const USER: SessionUser = {
  id: 7,
  username: 'admin',
  full_name: 'AASB Administrator',
  roles: ['super_admin'],
  permissions: ['casefile.create'],
  tenant: {
    id: 1,
    code: 'AASB',
    name: 'AASB Adjusters',
    slug: 'aasb',
    short_name: 'AASB',
    footer_note: 'Licensed Loss Adjusters & Investigators',
    logo_url: null,
  },
};

beforeEach(() => {
  setActivePinia(createPinia());
  sessionStorage.clear();
  vi.resetAllMocks();
  api.logoutRequest.mockResolvedValue(undefined);
});

describe('auth store', () => {
  it('stays anonymous on a first visit without a session hint', async () => {
    const auth = useAuthStore();

    await auth.restore();

    expect(auth.status).toBe('anonymous');
    expect(client.refreshAccessToken).not.toHaveBeenCalled();
  });

  it('restores the user from the refresh cookie and the session endpoint', async () => {
    sessionStorage.setItem('aasb.session', '1');
    client.refreshAccessToken.mockResolvedValue(true);
    api.getSession.mockResolvedValue(USER);

    const auth = useAuthStore();
    await auth.restore();

    expect(client.refreshAccessToken).toHaveBeenCalledTimes(1);
    expect(auth.status).toBe('authenticated');
    expect(auth.user).toEqual(USER);
    expect(auth.isAuthenticated).toBe(true);
    expect(auth.hasPermission('casefile.create')).toBe(true);
    expect(auth.hasPermission('admin.users')).toBe(false);
  });

  it('clears the hint when the refresh fails', async () => {
    sessionStorage.setItem('aasb.session', '1');
    client.refreshAccessToken.mockResolvedValue(false);

    const auth = useAuthStore();
    await auth.restore();

    expect(auth.status).toBe('anonymous');
    expect(sessionStorage.getItem('aasb.session')).toBeNull();
    expect(api.getSession).not.toHaveBeenCalled();
  });

  it('signs in, keeps the token in the client module and sets the hint', async () => {
    api.signInRequest.mockResolvedValue({ access_token: 'access-1', expires_in: 900, user: USER });

    const auth = useAuthStore();
    const outcome = await auth.signIn({ email: 'admin@aasb.local', password: 'secret' });

    expect(outcome).toBe('signed-in');
    expect(client.setAccessToken).toHaveBeenCalledWith('access-1');
    expect(auth.user).toEqual(USER);
    expect(auth.status).toBe('authenticated');
    expect(sessionStorage.getItem('aasb.session')).toBe('1');
  });

  it('reports MFA_REQUIRED without treating it as a signed-in session', async () => {
    api.signInRequest.mockRejectedValue(new ApiError(401, 'MFA_REQUIRED', 'code', undefined, undefined));

    const auth = useAuthStore();
    const outcome = await auth.signIn({ email: 'admin@aasb.local', password: 'secret' });

    expect(outcome).toBe('mfa-required');
    expect(auth.status).toBe('anonymous');
    expect(auth.user).toBeNull();
    expect(client.setAccessToken).not.toHaveBeenCalled();
  });

  it('rethrows other failures', async () => {
    api.signInRequest.mockRejectedValue(new ApiError(403, 'INVALID_CREDENTIALS', 'bad', undefined, undefined));

    const auth = useAuthStore();

    await expect(auth.signIn({ email: 'admin@aasb.local', password: 'wrong' })).rejects.toBeInstanceOf(ApiError);
  });

  it('signs out locally even when the logout call fails', async () => {
    api.signInRequest.mockResolvedValue({ access_token: 'access-1', expires_in: 900, user: USER });
    api.logoutRequest.mockRejectedValue(new Error('network'));

    const auth = useAuthStore();
    await auth.signIn({ email: 'admin@aasb.local', password: 'secret' });
    await auth.signOut();

    expect(auth.user).toBeNull();
    expect(auth.status).toBe('anonymous');
    expect(client.setAccessToken).toHaveBeenLastCalledWith(null);
    expect(sessionStorage.getItem('aasb.session')).toBeNull();
  });
});
