import { createPinia, setActivePinia } from 'pinia';
import { beforeEach, describe, expect, it } from 'vitest';
import { createMemoryHistory } from 'vue-router';

import { useAuthStore } from '../stores/auth';

import { createAppRouter } from './index';

import type { SessionUser } from '@aasb/contracts';

const TENANT: SessionUser['tenant'] = {
  id: 1,
  code: 'AASB',
  name: 'AASB Adjusters',
  slug: 'aasb',
  short_name: 'AASB',
  footer_note: 'Licensed Loss Adjusters & Investigators',
  logo_url: null,
};

const USER: SessionUser = {
  id: 7,
  username: 'admin',
  full_name: 'AASB Administrator',
  roles: ['super_admin'],
  permissions: ['casefile.create'],
  tenant: TENANT,
};

const ADMIN: SessionUser = {
  id: 8,
  username: 'office_admin',
  full_name: 'Office Administrator',
  roles: ['admin'],
  permissions: ['admin.users', 'admin.audit'],
  tenant: TENANT,
};

const AUDITOR: SessionUser = {
  id: 9,
  username: 'auditor',
  full_name: 'Audit Reader',
  roles: ['admin'],
  permissions: ['admin.audit'],
  tenant: TENANT,
};

const ADJUSTER: SessionUser = {
  id: 10,
  username: 'adjuster',
  full_name: 'Case Adjuster',
  roles: ['adjuster'],
  permissions: ['casefile.read.assigned', 'claim.read.own', 'claim.submit'],
  tenant: TENANT,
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
    expect(router.currentRoute.value.query['redirect']).toBe('/welcome');
  });

  it('sends a signed-in visitor away from /login', async () => {
    const auth = useAuthStore();
    auth.user = USER;
    auth.status = 'authenticated';

    const router = createAppRouter(createMemoryHistory());
    await router.push('/login');
    await router.isReady();

    expect(router.currentRoute.value.name).toBe('welcome');
  });

  it('lets a signed-in visitor reach /', async () => {
    const auth = useAuthStore();
    auth.user = USER;
    auth.status = 'authenticated';

    const router = createAppRouter(createMemoryHistory());
    await router.push('/');
    await router.isReady();

    expect(router.currentRoute.value.name).toBe('welcome');
  });

  it('keeps a user without an admin permission out of /admin', async () => {
    const auth = useAuthStore();
    auth.user = USER;
    auth.status = 'authenticated';

    const router = createAppRouter(createMemoryHistory());
    await router.push('/admin/users');
    await router.isReady();

    expect(router.currentRoute.value.name).toBe('casefiles');
  });

  it('sends /admin to the overview for an administrator', async () => {
    const auth = useAuthStore();
    auth.user = ADMIN;
    auth.status = 'authenticated';

    const router = createAppRouter(createMemoryHistory());
    await router.push('/admin');
    await router.isReady();

    expect(router.currentRoute.value.name).toBe('admin-overview');
  });

  it('lets an audit-only administrator open the overview but not user management', async () => {
    const auth = useAuthStore();
    auth.user = AUDITOR;
    auth.status = 'authenticated';

    const router = createAppRouter(createMemoryHistory());
    await router.push('/admin/overview');
    await router.isReady();
    expect(router.currentRoute.value.name).toBe('admin-overview');

    await router.push('/admin/users');
    expect(router.currentRoute.value.name).toBe('casefiles');
  });

  it('opens monthly claims for a claim reader and refuses it otherwise', async () => {
    const auth = useAuthStore();
    auth.user = ADJUSTER;
    auth.status = 'authenticated';

    const router = createAppRouter(createMemoryHistory());
    await router.push('/claims');
    await router.isReady();
    expect(router.currentRoute.value.name).toBe('claims');

    auth.user = USER;
    await router.push('/');
    await router.push('/claims');
    expect(router.currentRoute.value.name).toBe('casefiles');
  });
});
