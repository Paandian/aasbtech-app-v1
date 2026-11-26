<script setup lang="ts">
import { computed } from 'vue';
import { useRoute } from 'vue-router';

import AdminPageHeader from '../../components/AdminPageHeader.vue';
import AdminPanel from '../../components/AdminPanel.vue';

/**
 * The route, permission guard and side-nav entry exist before the module does. This page says so plainly instead of
 * rendering invented data, which is the same rule the pending queue cards follow.
 */
const route = useRoute();

const title = computed(() => (typeof route.meta.title === 'string' ? route.meta.title : 'Planned module'));
const description = computed(() =>
  typeof route.meta.description === 'string' ? route.meta.description : 'This administrative module is planned.',
);
</script>

<template>
  <AdminPageHeader :title="title" :lede="description" />

  <div class="admin-stack">
    <AdminPanel
      :title="title"
      subtitle="Route, guard and navigation are ready; the module is not."
      icon="clipboard"
      tone="amber"
    >
      <template #badge>
        <span class="planned-pill">Planned</span>
      </template>
      <div class="planned-body">
        <h2>{{ title }} is not built yet</h2>
        <p>
          The route, permission guard and navigation entry are in place so the admin surface can be tested end to end.
          No data is shown and no action is offered until the module slice lands.
        </p>
      </div>
    </AdminPanel>
  </div>
</template>

<style scoped>
.planned-pill {
  display: inline-flex;
  align-items: center;
  height: 22px;
  padding: 0 9px;
  border-radius: var(--radius-pill);
  background: var(--color-paper);
  box-shadow: inset 0 0 0 1px var(--tone-border, #f3dfbe);
  color: var(--tone-ink, var(--color-warning-strong));
  font-size: 11px;
  font-weight: var(--weight-medium);
}

.planned-body {
  display: grid;
  gap: var(--space-8);
  max-width: 74ch;
  padding: var(--space-8) var(--space-4);
}

.planned-body h2 {
  font-size: var(--text-card-title);
}

.planned-body p {
  color: var(--color-graphite);
  font-size: var(--text-ui);
}
</style>
