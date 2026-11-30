<script setup lang="ts">
import { RouterLink } from 'vue-router';

import type { RouteLocationRaw } from 'vue-router';

/**
 * One breadcrumb treatment for every screen. The last item is the current page and is not a link; earlier items carry
 * a primary link. Keeping the markup here stops each view from drifting into its own colour, spacing or separator.
 */
export type BreadcrumbItem = {
  label: string;
  to?: RouteLocationRaw;
};

defineProps<{ items: BreadcrumbItem[] }>();
</script>

<template>
  <nav class="app-breadcrumb" aria-label="Breadcrumb">
    <template v-for="(item, index) in items" :key="`${String(index)}-${item.label}`">
      <span v-if="index > 0" class="sep" aria-hidden="true">/</span>
      <RouterLink v-if="item.to" :to="item.to">{{ item.label }}</RouterLink>
      <span v-else class="current" :aria-current="index === items.length - 1 ? 'page' : undefined">
        {{ item.label }}
      </span>
    </template>
  </nav>
</template>

<style scoped>
.app-breadcrumb {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
  margin-bottom: var(--space-12);
  color: var(--color-ash-gray);
  font-size: var(--text-date);
}

.app-breadcrumb a {
  color: var(--color-primary);
  font-weight: var(--weight-regular);
  text-decoration: none;
}

.app-breadcrumb a:hover {
  color: var(--color-ink);
  text-decoration: underline;
}

.app-breadcrumb a:focus-visible {
  border-radius: 3px;
  outline: 2px solid var(--focus-ring);
  outline-offset: 2px;
}

.sep {
  color: var(--color-fog-gray);
}

.current {
  color: var(--color-graphite);
}
</style>
