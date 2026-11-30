import { defineStore } from 'pinia';
import { computed, ref } from 'vue';

import { getSession, logoutRequest, signInRequest } from '../api/auth';
import { ApiError, refreshAccessToken, setAccessToken } from '../api/client';

import type { PermissionCode, SessionUser, SignInRequest } from '@aasb/contracts';

/** Non-secret: it only says "a refresh cookie may exist", so a first visit does not fire a doomed refresh. */
const SESSION_HINT = 'aasb.session';

function hasSessionHint(): boolean {
  try {
    return sessionStorage.getItem(SESSION_HINT) === '1';
  } catch {
    return false;
  }
}

function setSessionHint(present: boolean): void {
  try {
    if (present) sessionStorage.setItem(SESSION_HINT, '1');
    else sessionStorage.removeItem(SESSION_HINT);
  } catch {
    // Storage can be disabled; the in-memory session still works for this tab.
  }
}

/** A fresh sign-in is a fresh bell announcement, even in a tab that already held the key. */
function clearBellAnnouncement(userId: number | undefined): void {
  if (userId === undefined) return;
  try {
    sessionStorage.removeItem(`aasb.bell.announced.${String(userId)}`);
    sessionStorage.removeItem(`aasb.tat.announced.${String(userId)}`);
    sessionStorage.removeItem(`aasb.tat.pending.${String(userId)}`);
  } catch {
    // Ignore storage failures.
  }
}

export type AuthStatus = 'unknown' | 'restoring' | 'anonymous' | 'authenticated';
export type SignInOutcome = 'signed-in' | 'mfa-required';

export const useAuthStore = defineStore('auth', () => {
  const user = ref<SessionUser | null>(null);
  const status = ref<AuthStatus>('unknown');

  const isAuthenticated = computed(() => status.value === 'authenticated' && user.value !== null);

  function hasPermission(permission: PermissionCode): boolean {
    return user.value?.permissions.includes(permission) ?? false;
  }

  function clear(): void {
    setAccessToken(null);
    clearBellAnnouncement(user.value?.id);
    user.value = null;
    status.value = 'anonymous';
    setSessionHint(false);
  }

  /** Called once before the router mounts. No hint means no cookie worth trying. */
  async function restore(): Promise<void> {
    if (status.value !== 'unknown') return;

    if (!hasSessionHint()) {
      status.value = 'anonymous';
      return;
    }

    status.value = 'restoring';
    if (!(await refreshAccessToken())) {
      clear();
      return;
    }

    try {
      user.value = await getSession();
      status.value = 'authenticated';
    } catch {
      clear();
    }
  }

  async function signIn(input: SignInRequest): Promise<SignInOutcome> {
    try {
      const result = await signInRequest(input);
      setAccessToken(result.access_token);
      clearBellAnnouncement(result.user.id);
      user.value = result.user;
      status.value = 'authenticated';
      setSessionHint(true);
      return 'signed-in';
    } catch (error) {
      if (error instanceof ApiError && error.code === 'MFA_REQUIRED') {
        setSessionHint(false);
        status.value = 'anonymous';
        return 'mfa-required';
      }
      throw error;
    }
  }

  async function signOut(): Promise<void> {
    try {
      await logoutRequest();
    } catch {
      // The local session is the source of truth; a failed logout must still sign this tab out.
    }
    clear();
  }

  function setUser(next: SessionUser): void {
    user.value = next;
  }

  return { user, status, isAuthenticated, hasPermission, restore, signIn, signOut, clear, setUser };
});
