import { createPinia, setActivePinia } from 'pinia';
import { beforeEach, describe, expect, it } from 'vitest';
import { createMemoryHistory } from 'vue-router';

import { useAuthStore } from '../stores/auth';

import { createAppRouter } from './index';

import type { SessionUser } from '@aasb/contracts';

const USER: SessionUser = {
  id: 7,
  username: 'admin',
  full_name: 'AASB Administrator',
  roles: ['super_admin'],
  permissions: ['casefile.create'],
};

beforeEach(() => {
  setActivePinia(createPinia());
});

describe('route guard', () => {
  it('sends an anonymous visitor from / to /login and keeps the target', async () => {
    const router = createAppRouter(createMemoryHistory());

    await router.push('/');
    await router.isReady();

    expect(router.currentRoute.value.name).toBe('login');
    expect(router.currentRoute.value.query['redirect']).toBe('/');
  });

  it('sends a signed-in visitor away from /login', async () => {
    const auth = useAuthStore();
    auth.user = USER;
    auth.status = 'authenticated';

    const router = createAppRouter(createMemoryHistory());
    await router.push('/login');
    await router.isReady();

    expect(router.currentRoute.value.name).toBe('casefiles');
  });

  it('lets a signed-in visitor reach /', async () => {
    const auth = useAuthStore();
    auth.user = USER;
    auth.status = 'authenticated';

    const router = createAppRouter(createMemoryHistory());
    await router.push('/');
    await router.isReady();

    expect(router.currentRoute.value.name).toBe('casefiles');
  });
});
