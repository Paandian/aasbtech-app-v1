<script setup lang="ts">
import { ADMIN_AREA_PERMISSIONS } from '@aasb/contracts';
import { useQuery } from '@tanstack/vue-query';
import { computed, ref } from 'vue';
import { RouterLink, useRoute, useRouter } from 'vue-router';

import { listMyTasks } from '../api/casefiles';
import { useAuthStore } from '../stores/auth';

import AdminNavIcon from './AdminNavIcon.vue';
import NotificationBell from './NotificationBell.vue';
import ProductBrand from './ProductBrand.vue';
import UserAvatar from './UserAvatar.vue';

import type { AdminNavIconName } from '../lib/adminIcons';
import type { RouteLocationRaw } from 'vue-router';

const auth = useAuthStore();
const route = useRoute();
const router = useRouter();

const signingOut = ref(false);

const canReadCasefiles = computed(
  () =>
    auth.hasPermission('casefile.read.all') ||
    auth.hasPermission('casefile.read.branch') ||
    auth.hasPermission('casefile.read.assigned'),
);

const myTasksQuery = useQuery({
  queryKey: ['casefiles', 'my-tasks', 'count'],
  queryFn: () => listMyTasks({ page: 1, page_size: 1 }),
  enabled: canReadCasefiles,
});
const myTasksCount = computed(() => myTasksQuery.data.value?.meta.total ?? 0);

type NavItem = {
  label: string;
  to: RouteLocationRaw;
  matches?: string[];
  prefix?: string;
  badge?: number;
  icon: AdminNavIconName;
};

/**
 * Top-level destinations. Admin appears for anyone holding an admin permission; its own sections (users, reference
 * data, system) belong in the SideNav inside the section, not in this global menu.
 */
const navItems = computed<NavItem[]>(() => {
  const items: NavItem[] = [
    { label: 'Welcome', to: { name: 'welcome' }, matches: ['welcome'], icon: 'home' },
    { label: 'Casefiles', to: { name: 'casefiles' }, matches: ['casefiles', 'casefile'], icon: 'file' },
    ...(canReadCasefiles.value
      ? [
          {
            label: 'My Tasks',
            to: { name: 'my-tasks' },
            matches: ['my-tasks'],
            icon: 'clipboard' as const,
            ...(myTasksCount.value > 0 ? { badge: myTasksCount.value } : {}),
          },
        ]
      : []),
    { label: 'Search', to: { name: 'casefile-search' }, matches: ['casefile-search'], icon: 'search' },
    ...(canReadCasefiles.value
      ? [
          {
            label: 'Listing',
            to: { name: 'listing' },
            matches: ['listing', 'listing-group', 'listing-stage'],
            prefix: '/listing',
            icon: 'map' as const,
          },
        ]
      : []),
  ];

  if (auth.hasPermission('claim.read.own') || auth.hasPermission('claim.read.all')) {
    items.push({
      label: 'Claims',
      to: { name: 'claims' },
      matches: ['claims', 'claim'],
      prefix: '/claims',
      icon: 'receipt',
    });
  }

  if (auth.hasPermission('report.view')) {
    items.push({
      label: 'Reports',
      to: { name: 'reports' },
      matches: ['reports'],
      prefix: '/reports',
      icon: 'activity',
    });
  }

  if (auth.hasPermission('dashboard.director.view')) {
    items.push({
      label: 'Director',
      to: { name: 'director-dashboard' },
      matches: ['director-dashboard'],
      prefix: '/director',
      icon: 'overview',
    });
  }

  if (auth.hasPermission('integration.view')) {
    items.push({
      label: 'Integrations',
      to: { name: 'integrations' },
      matches: ['integrations'],
      prefix: '/integrations',
      icon: 'plug',
    });
  }

  if (ADMIN_AREA_PERMISSIONS.some((permission) => auth.hasPermission(permission))) {
    items.push({ label: 'Admin', to: { name: 'admin' }, prefix: '/admin', icon: 'settings' });
  }

  return items;
});

function isCurrent(item: NavItem): boolean {
  if (item.matches?.includes(String(route.name))) return true;
  if (!item.prefix) return false;
  return route.path === item.prefix || route.path.startsWith(`${item.prefix}/`);
}

async function signOut(): Promise<void> {
  if (signingOut.value) return;
  signingOut.value = true;
  await auth.signOut();
  await router.replace({ name: 'login' });
}
</script>

<template>
  <header class="topbar">
    <div class="topbar-inner">
      <RouterLink class="brand-link" :to="{ name: 'welcome' }" aria-label="ADJors home">
        <ProductBrand />
      </RouterLink>

      <span class="nav-divider" aria-hidden="true"></span>

      <nav class="nav" aria-label="Primary">
        <RouterLink
          v-for="item in navItems"
          :key="item.label"
          class="nav-link"
          :class="{ 'is-current': isCurrent(item) }"
          :to="item.to"
          :title="item.label"
          :aria-label="item.label"
        >
          <AdminNavIcon class="nav-icon" :name="item.icon" />
          <span v-if="item.badge" class="nav-badge">{{ item.badge > 99 ? '99+' : item.badge }}</span>
        </RouterLink>
      </nav>

      <div class="account">
        <NotificationBell />
        <RouterLink class="account-link" :to="{ name: 'profile' }" aria-label="Open your profile" title="Profile">
          <UserAvatar :size="28" />
          <span class="account-name">{{ auth.user?.username ?? auth.user?.full_name }}</span>
        </RouterLink>
        <button class="btn btn-secondary btn-sm" type="button" :disabled="signingOut" @click="signOut">
          {{ signingOut ? 'Signing out…' : 'Sign out' }}
        </button>
      </div>
    </div>
  </header>
</template>

<style scoped>
.topbar {
  position: sticky;
  z-index: 30;
  top: 0;
  border-bottom: 1px solid var(--color-hairline);
  background: rgba(255, 255, 255, 0.94);
  backdrop-filter: blur(12px);
}

.topbar-inner {
  display: flex;
  align-items: center;
  gap: var(--space-12);
  width: min(var(--page-max), 100% - 48px);
  height: 64px;
  margin-inline: auto;
}

.brand-link {
  color: inherit;
  text-decoration: none;
}

.nav-divider {
  width: 1px;
  height: 22px;
  flex: none;
  background: var(--color-hairline-strong);
}

.nav {
  display: flex;
  align-items: center;
  gap: 4px;
}

.nav-link {
  position: relative;
  display: inline-grid;
  width: 30px;
  height: 30px;
  place-items: center;
  border-radius: var(--radius-nav);
  color: var(--color-graphite);
  text-decoration: none;
  transition:
    background 160ms var(--ease-out),
    color 160ms var(--ease-out);
}

.nav-icon {
  width: 17px;
  height: 17px;
}

.nav-link:hover {
  background: var(--color-mist-panel);
  color: var(--color-ink);
}

.nav-link.is-current {
  background: var(--color-info-wash);
  color: var(--color-primary);
}

.nav-badge {
  position: absolute;
  top: -2px;
  right: -3px;
  display: inline-flex;
  min-width: 15px;
  height: 15px;
  align-items: center;
  justify-content: center;
  padding: 0 3px;
  border: 2px solid var(--color-paper);
  border-radius: var(--radius-pill);
  background: var(--color-primary);
  color: var(--color-paper);
  font-size: 9px;
  font-weight: var(--weight-medium);
  line-height: 1;
}

.account {
  display: flex;
  align-items: center;
  gap: var(--space-10);
  margin-left: auto;
}

.account-name {
  color: var(--color-graphite);
  font-size: var(--text-date);
}

.account-link {
  display: inline-flex;
  align-items: center;
  gap: var(--space-8);
  padding: 2px 4px 2px 2px;
  border-radius: var(--radius-nav);
  color: inherit;
  text-decoration: none;
}

.account-link:hover {
  background: var(--color-mist-panel);
}

.account-link:focus-visible {
  outline: 2px solid var(--focus-ring);
  outline-offset: 2px;
}

.btn-sm {
  height: 30px;
  padding: 0 var(--space-12);
}

@media (max-width: 900px) {
  /* One primary navigation on tablet and mobile: the workspace drawer below the top bar. */
  .nav,
  .nav-divider {
    display: none;
  }
}

@media (max-width: 760px) {
  .topbar-inner {
    flex-wrap: wrap;
    width: calc(100% - 32px);
    height: auto;
    gap: 8px 12px;
    padding-block: 10px;
  }

  .brand-link {
    flex: 1;
  }

  .account {
    margin-left: auto;
  }

  .account-name {
    display: none;
  }
}
</style>
