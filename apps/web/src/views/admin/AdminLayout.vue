<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { RouterView, useRoute } from 'vue-router';

import AppShell from '../../components/AppShell.vue';
import SideNav, { type SideNavGroup, type SideNavItem } from '../../components/SideNav.vue';
import { useAuthStore } from '../../stores/auth';

import type { PermissionCode } from '@aasb/contracts';

type AdminNavItem = SideNavItem & { permission?: PermissionCode };
type AdminNavGroup = Omit<SideNavGroup, 'items'> & { items: AdminNavItem[] };

const auth = useAuthStore();
const route = useRoute();

const GROUPS: readonly AdminNavGroup[] = [
  {
    tone: 'blue',
    items: [{ label: 'Overview', icon: 'overview', to: { name: 'admin-overview' } }],
  },
  {
    id: 'users',
    title: 'Users & access',
    icon: 'users',
    tone: 'violet',
    items: [
      { label: 'Users', icon: 'users', to: { name: 'admin-users' }, permission: 'admin.users' },
      { label: 'Roles', icon: 'shield', to: { name: 'admin-roles' }, permission: 'admin.users' },
    ],
  },
  {
    id: 'organisation',
    title: 'Organisation',
    icon: 'building',
    tone: 'green',
    items: [
      { label: 'Branches', icon: 'building', to: { name: 'admin-branches' }, permission: 'admin.masterdata' },
      { label: 'Departments', icon: 'network', to: { name: 'admin-departments' }, permission: 'admin.masterdata' },
      { label: 'Classifications', icon: 'tags', to: { name: 'admin-classifications' }, permission: 'admin.masterdata' },
      { label: 'States', icon: 'map', to: { name: 'admin-states' }, permission: 'admin.masterdata' },
      { label: 'Districts', icon: 'pin', to: { name: 'admin-districts' }, permission: 'admin.masterdata' },
    ],
  },
  {
    id: 'insurance',
    title: 'Insurance',
    icon: 'briefcase',
    tone: 'amber',
    items: [
      { label: 'Insurers', icon: 'briefcase', to: { name: 'admin-insurers' }, permission: 'admin.masterdata' },
      { label: 'Handlers', icon: 'headset', to: { name: 'admin-handlers' }, permission: 'admin.masterdata' },
      { label: 'TAT thresholds', icon: 'clock', to: { name: 'admin-tat' }, permission: 'admin.masterdata' },
    ],
  },
  {
    id: 'documents',
    title: 'Documents',
    icon: 'file',
    tone: 'teal',
    items: [
      {
        label: 'Document types',
        icon: 'file',
        to: { name: 'admin-document-types' },
        permission: 'admin.masterdata',
      },
    ],
  },
  {
    id: 'oversight',
    title: 'Oversight',
    icon: 'clipboard',
    tone: 'rose',
    items: [
      { label: 'Audit', icon: 'clipboard', to: { name: 'admin-audit' }, permission: 'admin.audit' },
      { label: 'Integrations', icon: 'plug', to: { name: 'admin-integrations' }, permission: 'integration.view' },
      { label: 'Bulletins', icon: 'megaphone', to: { name: 'admin-bulletins' }, permission: 'admin.masterdata' },
    ],
  },
  {
    id: 'system',
    title: 'System',
    icon: 'settings',
    tone: 'slate',
    locked: true,
    items: [
      { label: 'Settings', icon: 'settings', to: { name: 'admin-settings' }, permission: 'admin.settings' },
      { label: 'Tenant profile', icon: 'building', to: { name: 'admin-tenant' }, permission: 'admin.settings' },
      { label: 'Email', icon: 'mail', to: { name: 'admin-email' }, permission: 'admin.settings' },
      { label: 'Claim settings', icon: 'receipt', to: { name: 'admin-claim-settings' }, permission: 'admin.settings' },
      { label: 'Maintenance', icon: 'wrench', to: { name: 'admin-maintenance' }, permission: 'admin.settings' },
      { label: 'Jobs & outbox', icon: 'refresh', to: { name: 'admin-jobs' }, permission: 'admin.jobs' },
      { label: 'Active sessions', icon: 'monitor', to: { name: 'admin-sessions' }, permission: 'admin.settings' },
      { label: 'Storage health', icon: 'database', to: { name: 'admin-storage' }, permission: 'admin.settings' },
      { label: 'System status', icon: 'activity', to: { name: 'admin-status' }, permission: 'admin.settings' },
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
 * The rail lands expanded with every group closed so the labels are visible while the overview keeps a clean page.
 * Collapsing is a choice the user makes; clicking a group in the icon rail unfolds it. A deep link opens only the group
 * that owns the current page.
 */
const ADMIN_NAV_COLLAPSED_KEY = 'aasb.admin.nav.collapsed';

function initialRailCollapsed(): boolean {
  try {
    return localStorage.getItem(ADMIN_NAV_COLLAPSED_KEY) === 'true';
  } catch {
    return false;
  }
}

const railCollapsed = ref(initialRailCollapsed());

watch(railCollapsed, (value) => {
  try {
    localStorage.setItem(ADMIN_NAV_COLLAPSED_KEY, String(value));
  } catch {
    // Ignore storage failures; the rail still works for this visit.
  }
});

/**
 * Twenty-four links are too much to sit above the page on a phone. Below 900px the same nav is a disclosure that starts
 * closed; the desktop rail is unchanged.
 */
const isNarrow = ref(window.matchMedia('(max-width: 900px)').matches);
const mobileNav = ref<HTMLDetailsElement | null>(null);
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

/** Picking a destination on a phone closes the menu so the page is visible immediately. */
watch(
  () => route.fullPath,
  () => {
    if (mobileNav.value) mobileNav.value.open = false;
  },
);
</script>

<template>
  <AppShell :nav-collapsed="railCollapsed && !isNarrow">
    <template #sidenav>
      <details v-if="isNarrow" ref="mobileNav" class="admin-nav-disclosure">
        <summary>
          <span>Admin menu</span>
          <span class="admin-nav-hint">Jump to a module</span>
        </summary>
        <SideNav title="Admin" :groups="groups" />
      </details>

      <SideNav
        v-else
        title="Admin"
        :groups="groups"
        collapsible
        :collapsed="railCollapsed"
        @toggle-collapse="railCollapsed = !railCollapsed"
      />
    </template>

    <RouterView v-slot="{ Component }">
      <component :is="Component" :key="route.name" />
    </RouterView>
  </AppShell>
</template>

<style scoped>
.admin-nav-disclosure {
  overflow: hidden;
  border: 1px solid var(--color-hairline);
  border-radius: var(--radius-card);
  background: var(--color-paper);
}

.admin-nav-disclosure summary {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-8);
  padding: 10px var(--space-12);
  color: var(--color-ink);
  font-size: var(--text-ui);
  font-weight: var(--weight-medium);
  cursor: pointer;
  list-style: none;
}

.admin-nav-disclosure summary::-webkit-details-marker {
  display: none;
}

.admin-nav-hint {
  margin-left: auto;
  color: var(--color-ash-gray);
  font-size: var(--text-date);
  font-weight: var(--weight-regular);
}

.admin-nav-disclosure summary::after {
  color: var(--color-ash-gray);
  content: '▾';
}

.admin-nav-disclosure[open] summary {
  border-bottom: 1px solid var(--color-hairline);
  background: var(--color-mist-panel);
}

.admin-nav-disclosure[open] summary::after {
  content: '▴';
}

.admin-nav-disclosure :deep(.side-nav) {
  border: 0;
  border-radius: 0 0 var(--radius-card) var(--radius-card);
}

/* The summary already names the menu; the rail header would only repeat it on a phone. */
.admin-nav-disclosure :deep(.side-head) {
  display: none;
}
</style>
