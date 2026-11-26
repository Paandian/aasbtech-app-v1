<script setup lang="ts">
import { computed } from 'vue';
import { RouterLink, type RouteLocationRaw } from 'vue-router';

/**
 * Contextual navigation for a section with sub-pages. The admin dashboard uses grouped items; a caller with one flat
 * list still passes `items`. Groups with no visible items are the caller's responsibility to filter out.
 */
export type SideNavItem = {
  label: string;
  to: RouteLocationRaw;
  badge?: string | number;
  /** Marks an item only a super administrator can see, so the restriction is visible rather than implied. */
  locked?: boolean;
};

export type SideNavGroup = {
  title?: string;
  locked?: boolean;
  items: SideNavItem[];
};

const props = defineProps<{
  title?: string;
  items?: SideNavItem[];
  groups?: SideNavGroup[];
}>();

const rendered = computed<SideNavGroup[]>(() => {
  if (props.groups) return props.groups;
  return [{ items: props.items ?? [] }];
});
</script>

<template>
  <nav class="side-nav" :aria-label="title ?? 'Section navigation'">
    <p v-if="title" class="side-title">{{ title }}</p>

    <section v-for="(group, index) in rendered" :key="group.title ?? index" class="side-group">
      <p v-if="group.title" class="side-group-title">
        <span>{{ group.title }}</span>
        <span v-if="group.locked" class="side-lock" title="Super administrator only">Super</span>
      </p>

      <RouterLink
        v-for="item in group.items"
        :key="item.label"
        class="side-link"
        :to="item.to"
        active-class="is-current"
      >
        <span class="side-label">
          {{ item.label }}
          <span v-if="item.locked" class="side-lock" title="Super administrator only">Super</span>
        </span>
        <span v-if="item.badge !== undefined" class="side-badge">{{ item.badge }}</span>
      </RouterLink>
    </section>
  </nav>
</template>

<style scoped>
.side-nav {
  display: grid;
  gap: var(--space-8);
  padding: var(--space-8);
  border: 1px solid var(--color-hairline);
  border-radius: var(--radius-card);
  background: var(--color-paper);
}

.side-title {
  padding: 6px 10px 0;
  color: var(--color-ash-gray);
  font-size: var(--text-label);
  font-weight: var(--weight-medium);
  letter-spacing: 0.5px;
  text-transform: uppercase;
}

.side-group {
  display: grid;
  gap: 2px;
}

.side-group + .side-group {
  padding-top: var(--space-8);
  border-top: 1px solid var(--color-hairline);
}

.side-group-title {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-6);
  padding: 6px 10px 4px;
  color: var(--color-ash-gray);
  font-size: 10px;
  font-weight: var(--weight-medium);
  letter-spacing: 0.45px;
  text-transform: uppercase;
}

.side-link {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-8);
  padding: 7px 10px;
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

.side-label {
  display: inline-flex;
  align-items: center;
  gap: var(--space-6);
  min-width: 0;
}

.side-lock {
  display: inline-flex;
  align-items: center;
  height: 16px;
  padding: 0 5px;
  border-radius: var(--radius-pill);
  background: var(--color-warning-wash);
  color: var(--color-warning-strong);
  font-size: 9px;
  font-weight: var(--weight-medium);
  letter-spacing: 0.2px;
  text-transform: uppercase;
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
