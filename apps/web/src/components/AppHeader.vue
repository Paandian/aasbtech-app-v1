<script setup lang="ts">
import { ADMIN_AREA_PERMISSIONS } from '@aasb/contracts';
import { computed, ref } from 'vue';
import { RouterLink, useRoute, useRouter } from 'vue-router';

import { primaryRole, roleLabel, sortRoles } from '../lib/roles';
import { useAuthStore } from '../stores/auth';

import NotificationBell from './NotificationBell.vue';
import ProductBrand from './ProductBrand.vue';
import UserAvatar from './UserAvatar.vue';

import type { RouteLocationRaw } from 'vue-router';

const auth = useAuthStore();
const route = useRoute();
const router = useRouter();

const signingOut = ref(false);
const roles = computed(() => sortRoles(auth.user?.roles ?? []));
const badgeRole = computed(() => primaryRole(roles.value));

type NavItem = { label: string; to: RouteLocationRaw; matches?: string[]; prefix?: string };

/**
 * Top-level destinations. Admin appears for anyone holding an admin permission; its own sections (users, reference
 * data, system) belong in the SideNav inside the section, not in this global menu.
 */
const navItems = computed<NavItem[]>(() => {
  const items: NavItem[] = [
    { label: 'Casefiles', to: { name: 'casefiles' }, matches: ['casefiles', 'casefile'] },
    { label: 'Search', to: { name: 'casefile-search' }, matches: ['casefile-search'] },
  ];

  if (auth.hasPermission('claim.read.own') || auth.hasPermission('claim.read.all')) {
    items.push({ label: 'Claims', to: { name: 'claims' }, matches: ['claims', 'claim'], prefix: '/claims' });
  }

  if (auth.hasPermission('report.view')) {
    items.push({ label: 'Reports', to: { name: 'reports' }, matches: ['reports'], prefix: '/reports' });
  }

  if (ADMIN_AREA_PERMISSIONS.some((permission) => auth.hasPermission(permission))) {
    items.push({ label: 'Admin', to: { name: 'admin' }, prefix: '/admin' });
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
      <RouterLink class="brand-link" :to="{ name: 'casefiles' }" aria-label="ADJors casefiles">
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
        >
          {{ item.label }}
        </RouterLink>
      </nav>

      <div class="account">
        <NotificationBell />
        <RouterLink class="account-avatar" :to="{ name: 'profile' }" aria-label="Open your profile" title="Profile">
          <UserAvatar :size="28" />
        </RouterLink>
        <span class="account-name">{{ auth.user?.username ?? auth.user?.full_name }}</span>
        <span class="role-pill" :title="roles.map((role) => roleLabel(role)).join(', ')">
          {{ roleLabel(badgeRole ?? '') }}{{ roles.length > 1 ? ` +${String(roles.length - 1)}` : '' }}
        </span>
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
  display: inline-flex;
  align-items: center;
  height: 28px;
  padding: 0 9px;
  border-radius: var(--radius-nav);
  color: var(--color-graphite);
  font-size: var(--text-nav);
  font-weight: var(--weight-w450);
  text-decoration: none;
  transition:
    background 160ms var(--ease-out),
    color 160ms var(--ease-out);
}

.nav-link:hover {
  background: var(--color-mist-panel);
  color: var(--color-ink);
}

.nav-link.is-current {
  background: var(--color-info-wash);
  color: var(--color-primary);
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

.account-avatar {
  display: inline-flex;
  border-radius: 50%;
  text-decoration: none;
}

.account-avatar:focus-visible {
  outline: 2px solid var(--focus-ring);
  outline-offset: 2px;
}

.role-pill {
  display: inline-flex;
  align-items: center;
  height: 22px;
  padding: 0 9px;
  border-radius: var(--radius-pill);
  background: var(--color-chip-gray);
  color: var(--color-graphite);
  font-size: 11px;
  font-weight: var(--weight-medium);
  text-transform: capitalize;
  white-space: nowrap;
}

.btn-sm {
  height: 30px;
  padding: 0 var(--space-12);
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

  .nav-divider {
    display: none;
  }

  .nav {
    order: 3;
    width: 100%;
    overflow-x: auto;
  }

  .nav-link {
    flex: none;
  }

  .account {
    margin-left: auto;
  }

  .account-name,
  .role-pill {
    display: none;
  }
}
</style>
