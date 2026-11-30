<script setup lang="ts">
import { ADMIN_AREA_PERMISSIONS } from '@aasb/contracts';
import { useQuery } from '@tanstack/vue-query';
import { computed, ref, watch } from 'vue';
import { useRoute } from 'vue-router';

import { listMyTasks } from '../api/casefiles';
import { useAuthStore } from '../stores/auth';
import SideNav, { type SideNavItem } from './SideNav.vue';

const auth = useAuthStore();
const route = useRoute();
const NAV_COLLAPSED_KEY = 'aasb.workspace.nav.collapsed';

function initialCollapsed(): boolean {
  try {
    return localStorage.getItem(NAV_COLLAPSED_KEY) === 'true';
  } catch {
    return false;
  }
}

const collapsed = ref(initialCollapsed());
const mobileNav = ref<HTMLDetailsElement | null>(null);

watch(collapsed, (value) => {
  try {
    localStorage.setItem(NAV_COLLAPSED_KEY, String(value));
  } catch {
    // Ignore storage failures; the rail still works for this visit.
  }
});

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

const items = computed<SideNavItem[]>(() => {
  const list: SideNavItem[] = [{ label: 'Welcome', icon: 'home', to: { name: 'welcome' } }];

  if (canReadCasefiles.value) {
    list.push({ label: 'Casefiles', icon: 'file', to: { name: 'casefiles' } });
    list.push({
      label: 'My Tasks',
      icon: 'clipboard',
      to: { name: 'my-tasks' },
      ...(myTasksQuery.data.value?.meta.total ? { badge: myTasksQuery.data.value.meta.total } : {}),
    });
    list.push({ label: 'Listing', icon: 'map', to: { name: 'listing' } });
    list.push({ label: 'Search', icon: 'search', to: { name: 'casefile-search' } });
  }

  if (auth.hasPermission('claim.read.own') || auth.hasPermission('claim.read.all')) {
    list.push({ label: 'Claims', icon: 'receipt', to: { name: 'claims' } });
  }
  if (auth.hasPermission('report.view')) {
    list.push({ label: 'Reports', icon: 'activity', to: { name: 'reports' } });
  }
  if (auth.hasPermission('dashboard.director.view')) {
    list.push({ label: 'Director', icon: 'overview', to: { name: 'director-dashboard' } });
  }
  if (auth.hasPermission('integration.view')) {
    list.push({ label: 'Integrations', icon: 'plug', to: { name: 'integrations' } });
  }
  if (ADMIN_AREA_PERMISSIONS.some((permission) => auth.hasPermission(permission))) {
    list.push({ label: 'Admin', icon: 'settings', to: { name: 'admin' } });
  }
  list.push({ label: 'My profile', icon: 'user', to: { name: 'profile' } });
  return list;
});

watch(
  () => route.fullPath,
  () => {
    if (mobileNav.value) mobileNav.value.open = false;
  },
);

/** The native details element does not close on Escape, so the drawer listens for it explicitly. */
function closeMobile(): void {
  if (mobileNav.value) mobileNav.value.open = false;
}
</script>

<template>
  <details ref="mobileNav" class="workspace-nav-mobile" @keydown.esc="closeMobile">
    <summary>
      <span>Workspace menu</span>
      <span class="summary-hint">Casefiles, tasks and reports</span>
    </summary>
    <SideNav title="Workspace" eyebrow="AASB" menu-name="workspace" :items="items" />
  </details>

  <div class="workspace-nav-desktop">
    <SideNav
      title="Workspace"
      eyebrow="AASB"
      menu-name="workspace"
      rail-labels
      :items="items"
      collapsible
      :collapsed="collapsed"
      @toggle-collapse="collapsed = !collapsed"
    />
  </div>
</template>

<style scoped>
.workspace-nav-mobile {
  overflow: hidden;
  border: 1px solid var(--color-hairline);
  border-radius: var(--radius-card);
  background: var(--color-paper);
}

.workspace-nav-mobile summary {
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

.workspace-nav-mobile summary::-webkit-details-marker {
  display: none;
}

.workspace-nav-mobile summary::after {
  color: var(--color-ash-gray);
  content: '▾';
}

.workspace-nav-mobile[open] summary {
  border-bottom: 1px solid var(--color-hairline);
  background: var(--color-mist-panel);
}

.workspace-nav-mobile[open] summary::after {
  content: '▴';
}

.summary-hint {
  margin-left: auto;
  color: var(--color-ash-gray);
  font-size: var(--text-date);
  font-weight: var(--weight-regular);
}

.workspace-nav-mobile :deep(.side-head) {
  display: none;
}

@media (min-width: 901px) {
  .workspace-nav-mobile {
    display: none;
  }
}

@media (max-width: 900px) {
  .workspace-nav-desktop {
    display: none;
  }
}
</style>
