<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import { RouterView } from 'vue-router';

import AppShell from '../../components/AppShell.vue';
import SideNav, { type SideNavGroup, type SideNavItem } from '../../components/SideNav.vue';
import { useAuthStore } from '../../stores/auth';

import type { PermissionCode } from '@aasb/contracts';

type AdminNavItem = SideNavItem & { permission?: PermissionCode };
type AdminNavGroup = Omit<SideNavGroup, 'items'> & { items: AdminNavItem[] };

const auth = useAuthStore();

const GROUPS: readonly AdminNavGroup[] = [
  { items: [{ label: 'Overview', to: { name: 'admin-overview' } }] },
  {
    title: 'Users & access',
    items: [
      { label: 'Users', to: { name: 'admin-users' }, permission: 'admin.users' },
      { label: 'Roles', to: { name: 'admin-roles' }, permission: 'admin.users' },
    ],
  },
  {
    title: 'Organisation',
    items: [
      { label: 'Branches', to: { name: 'admin-branches' }, permission: 'admin.masterdata' },
      { label: 'Departments', to: { name: 'admin-departments' }, permission: 'admin.masterdata' },
      { label: 'Classifications', to: { name: 'admin-classifications' }, permission: 'admin.masterdata' },
      { label: 'States', to: { name: 'admin-states' }, permission: 'admin.masterdata' },
      { label: 'Districts', to: { name: 'admin-districts' }, permission: 'admin.masterdata' },
    ],
  },
  {
    title: 'Insurance',
    items: [
      { label: 'Insurers', to: { name: 'admin-insurers' }, permission: 'admin.masterdata' },
      { label: 'Handlers', to: { name: 'admin-handlers' }, permission: 'admin.masterdata' },
      { label: 'TAT thresholds', to: { name: 'admin-tat' }, permission: 'admin.masterdata' },
    ],
  },
  {
    title: 'Documents',
    items: [{ label: 'Document types', to: { name: 'admin-document-types' }, permission: 'admin.masterdata' }],
  },
  {
    title: 'Oversight',
    items: [
      { label: 'Audit', to: { name: 'admin-audit' }, permission: 'admin.audit' },
      { label: 'Integrations', to: { name: 'admin-integrations' }, permission: 'integration.view' },
      { label: 'Bulletins', to: { name: 'admin-bulletins' }, permission: 'admin.masterdata' },
    ],
  },
  {
    title: 'System',
    locked: true,
    items: [
      { label: 'Settings', to: { name: 'admin-settings' }, permission: 'admin.settings' },
      { label: 'Email', to: { name: 'admin-email' }, permission: 'admin.settings' },
      { label: 'Claim settings', to: { name: 'admin-claim-settings' }, permission: 'admin.settings' },
      { label: 'Maintenance', to: { name: 'admin-maintenance' }, permission: 'admin.settings' },
      { label: 'Jobs & outbox', to: { name: 'admin-jobs' }, permission: 'admin.jobs' },
      { label: 'Active sessions', to: { name: 'admin-sessions' }, permission: 'admin.settings' },
      { label: 'Storage health', to: { name: 'admin-storage' }, permission: 'admin.settings' },
      { label: 'System status', to: { name: 'admin-status' }, permission: 'admin.settings' },
    ],
  },
];

const groups = computed<SideNavGroup[]>(() =>
  GROUPS.map((group) => ({
    ...group,
    items: group.items.filter((item) => !item.permission || auth.hasPermission(item.permission)),
  })).filter((group) => group.items.length > 0),
);

/**
 * Twenty-four links are too much to sit above the page on a phone. Below 900px the same nav is a disclosure that starts
 * closed; the desktop tree is unchanged.
 */
const isNarrow = ref(false);
let media: MediaQueryList | null = null;

function syncWidth(event: MediaQueryList | MediaQueryListEvent): void {
  isNarrow.value = event.matches;
}

onMounted(() => {
  media = window.matchMedia('(max-width: 900px)');
  syncWidth(media);
  media.addEventListener('change', syncWidth);
});

onBeforeUnmount(() => {
  media?.removeEventListener('change', syncWidth);
});
</script>

<template>
  <AppShell>
    <template #sidenav>
      <details v-if="isNarrow" class="admin-nav-disclosure">
        <summary>Admin menu</summary>
        <SideNav title="Admin" :groups="groups" />
      </details>
      <SideNav v-else title="Admin" :groups="groups" />
    </template>

    <RouterView />
  </AppShell>
</template>

<style scoped>
.admin-nav-disclosure {
  border: 1px solid var(--color-hairline);
  border-radius: var(--radius-card);
  background: var(--color-paper);
}

.admin-nav-disclosure summary {
  padding: 11px var(--space-12);
  color: var(--color-ink);
  font-size: var(--text-ui);
  font-weight: var(--weight-medium);
  cursor: pointer;
  list-style: none;
}

.admin-nav-disclosure summary::-webkit-details-marker {
  display: none;
}

.admin-nav-disclosure summary::after {
  float: right;
  color: var(--color-ash-gray);
  content: '▾';
}

.admin-nav-disclosure[open] summary {
  border-bottom: 1px solid var(--color-hairline);
}

.admin-nav-disclosure[open] summary::after {
  content: '▴';
}

.admin-nav-disclosure :deep(.side-nav) {
  border: 0;
  border-radius: 0 0 var(--radius-card) var(--radius-card);
}
</style>
