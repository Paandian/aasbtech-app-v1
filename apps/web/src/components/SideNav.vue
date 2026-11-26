<script setup lang="ts">
import { RouterLink, type RouteLocationRaw } from 'vue-router';

/**
 * Contextual navigation for a section with sub-pages. The admin dashboard will use it for Users, Reference data,
 * Settings, and similar; the global destinations stay in AppHeader.
 */
defineProps<{
  title?: string;
  items: Array<{ label: string; to: RouteLocationRaw; badge?: string | number }>;
}>();
</script>

<template>
  <nav class="side-nav" :aria-label="title ?? 'Section navigation'">
    <p v-if="title" class="side-title">{{ title }}</p>
    <RouterLink v-for="item in items" :key="item.label" class="side-link" :to="item.to" active-class="is-current">
      <span>{{ item.label }}</span>
      <span v-if="item.badge !== undefined" class="side-badge">{{ item.badge }}</span>
    </RouterLink>
  </nav>
</template>

<style scoped>
.side-nav {
  display: grid;
  gap: 2px;
  padding: var(--space-8);
  border: 1px solid var(--color-hairline);
  border-radius: var(--radius-card);
  background: var(--color-paper);
}

.side-title {
  padding: 6px 10px 8px;
  color: var(--color-ash-gray);
  font-size: var(--text-label);
  font-weight: var(--weight-medium);
  letter-spacing: 0.5px;
  text-transform: uppercase;
}

.side-link {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-8);
  padding: 8px 10px;
  border-radius: var(--radius-nav);
  color: var(--color-graphite);
  font-size: var(--text-ui);
  text-decoration: none;
  transition:
    background 140ms var(--ease-out),
    color 140ms var(--ease-out);
}

.side-link:hover {
  background: var(--color-mist-panel);
  color: var(--color-ink);
}

.side-link.is-current {
  background: var(--color-info-wash);
  color: var(--color-primary);
  font-weight: var(--weight-medium);
}

.side-badge {
  display: inline-flex;
  align-items: center;
  height: 20px;
  padding: 0 7px;
  border-radius: var(--radius-pill);
  background: var(--color-chip-gray);
  color: var(--color-graphite);
  font-size: 11px;
  font-weight: var(--weight-medium);
}
</style>
