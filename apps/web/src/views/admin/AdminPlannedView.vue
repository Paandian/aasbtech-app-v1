<script setup lang="ts">
import { computed } from 'vue';
import { useRoute } from 'vue-router';

import AdminPageHeader from '../../components/AdminPageHeader.vue';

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
    <section class="admin-planned">
      <span class="planned-pill">Planned</span>
      <h2>{{ title }} is not built yet</h2>
      <p>
        The route, permission guard and navigation entry are in place so the admin surface can be tested end to end. No
        data is shown and no action is offered until the module slice lands.
      </p>
    </section>
  </div>
</template>

<style scoped>
.planned-pill {
  justify-self: center;
  display: inline-flex;
  align-items: center;
  height: 22px;
  padding: 0 9px;
  border-radius: var(--radius-pill);
  background: var(--color-warning-wash);
  color: var(--color-warning-strong);
  font-size: 11px;
  font-weight: var(--weight-medium);
}
</style>
