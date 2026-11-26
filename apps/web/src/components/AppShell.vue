<script setup lang="ts">
import AppFooter from './AppFooter.vue';
import AppHeader from './AppHeader.vue';

/**
 * The application frame. Header and footer are shared components; pages pass their content in the default slot.
 * A section with sub-pages (the future admin dashboard) passes a SideNav in the `sidenav` slot and gets a
 * two-column layout without changing its own page markup.
 */
</script>

<template>
  <div class="shell">
    <AppHeader />

    <div class="shell-body" :class="{ 'has-sidenav': $slots['sidenav'] }">
      <aside v-if="$slots['sidenav']" class="shell-nav" aria-label="Section navigation">
        <slot name="sidenav" />
      </aside>

      <main class="page">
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
  grid-template-columns: 220px minmax(0, 1fr);
  align-items: start;
  gap: var(--space-24);
}

.shell-nav {
  position: sticky;
  top: 88px;
  max-height: calc(100dvh - 104px);
  overflow-y: auto;
  overscroll-behavior: contain;
}

.page {
  min-width: 0;
}

@media (max-width: 900px) {
  .shell-body.has-sidenav {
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
