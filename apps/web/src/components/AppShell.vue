<script setup lang="ts">
import AppFooter from './AppFooter.vue';
import AppHeader from './AppHeader.vue';
import AppSideNav from './AppSideNav.vue';
import MaintenanceBanner from './MaintenanceBanner.vue';
import PageBack from './PageBack.vue';
import WorkspaceBulletins from './WorkspaceBulletins.vue';

/**
 * The application frame. Header and footer are shared components; pages pass their content in the default slot.
 * A section with sub-pages passes a SideNav in the `sidenav` slot and gets a two-column layout without changing its
 * own page markup. `navCollapsed` narrows that column to an icon rail without moving the page content.
 */
withDefaults(defineProps<{ navCollapsed?: boolean }>(), { navCollapsed: false });
</script>

<template>
  <div class="shell">
    <AppHeader />
    <MaintenanceBanner />
    <WorkspaceBulletins />

    <div
      class="shell-body has-sidenav"
      :class="{
        'has-global-nav': !$slots['sidenav'],
        'nav-collapsed': $slots['sidenav'] && navCollapsed,
      }"
    >
      <aside class="shell-nav" aria-label="Workspace navigation">
        <AppSideNav v-if="!$slots['sidenav']" />
        <slot v-else name="sidenav" />
      </aside>

      <main class="page">
        <PageBack />
        <slot />
      </main>
    </div>

    <AppFooter />
  </div>
</template>

<style scoped>
.shell {
  display: flex;
  flex-direction: column;
  min-height: 100dvh;
}

.shell-body {
  flex: 1;
  width: min(var(--page-max), 100% - 48px);
  margin-inline: auto;
  padding: var(--space-24) 0 var(--space-48);
}

.shell-body.has-sidenav {
  display: grid;
  grid-template-columns: 236px minmax(0, 1fr);
  align-items: start;
  gap: var(--space-24);
  transition: grid-template-columns 180ms var(--ease-out);
}

.shell-body.has-sidenav.nav-collapsed {
  grid-template-columns: 72px minmax(0, 1fr);
}

.shell-nav {
  position: sticky;
  top: 88px;
  max-height: calc(100dvh - 104px);
  overflow-y: auto;
  overscroll-behavior: contain;
}

/* The workspace nav is short and its collapsed rail needs room for hover labels. */
.shell-body.has-global-nav .shell-nav {
  overflow: visible;
}

.page {
  min-width: 0;
}

@media (max-width: 900px) {
  .shell-body.has-sidenav,
  .shell-body.has-sidenav.nav-collapsed {
    grid-template-columns: minmax(0, 1fr);
  }

  .shell-nav {
    position: static;
    max-height: none;
    overflow: visible;
  }
}

@media (max-width: 640px) {
  .shell-body {
    width: calc(100% - 32px);
    padding-top: var(--space-16);
  }
}
</style>

<style>
/*
 * The global workspace rail controls its own collapsed state inside SideNav, so the outer grid cannot use a scoped
 * :has() selector to see it. This rule is intentionally global, anchored on the shell root.
 */
.shell .shell-body.has-global-nav:has(.side-nav.is-collapsed) {
  grid-template-columns: 72px minmax(0, 1fr);
}
</style>
