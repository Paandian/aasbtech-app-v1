<script setup lang="ts">
import { useQuery } from '@tanstack/vue-query';
import { computed } from 'vue';

import { getPublicBulletins } from '../api/public';
import { useTenantBranding } from '../composables/useTenantBranding';

/**
 * The quiet notice board under the sign-in card. Only bulletins that target everyone appear here; role- or
 * branch-scoped notices wait for the signed-in workspace. No author, audience rule or modal is ever exposed.
 */
const { slug, isError: tenantMissing } = useTenantBranding();

const { data } = useQuery({
  queryKey: computed(() => ['public', 'bulletins', slug.value ?? 'default']),
  queryFn: () => getPublicBulletins(slug.value),
  enabled: computed(() => !tenantMissing.value),
  staleTime: 60_000,
  retry: false,
});

const items = computed(() => data.value ?? []);
</script>

<template>
  <section v-if="items.length" class="signin-board" aria-labelledby="signin-board-title">
    <h2 id="signin-board-title">Notices</h2>
    <article
      v-for="item in items"
      :key="item.id"
      class="notice"
      :class="`is-${item.severity}`"
      :aria-label="`${item.severity} notice`"
    >
      <div class="notice-head">
        <span class="notice-severity">{{ item.severity }}</span>
        <h3>{{ item.title }}</h3>
      </div>
      <p class="notice-body">{{ item.body }}</p>
    </article>
  </section>
</template>

<style scoped>
.signin-board {
  display: grid;
  gap: var(--space-8);
  margin-top: var(--space-16);
}

.signin-board > h2 {
  color: var(--color-ash-gray);
  font-size: 10px;
  font-weight: var(--weight-medium);
  letter-spacing: 0.6px;
  text-transform: uppercase;
}

.notice {
  padding: 10px var(--space-12);
  border-left: 3px solid var(--color-primary);
  border-radius: 0 var(--radius-inner) var(--radius-inner) 0;
  background: var(--color-paper);
  box-shadow: inset 0 0 0 1px var(--color-hairline);
}

.notice.is-warning {
  border-left-color: var(--color-warning);
}

.notice.is-critical {
  border-left-color: var(--color-danger);
}

.notice-head {
  display: flex;
  align-items: baseline;
  gap: var(--space-8);
}

.notice-head h3 {
  min-width: 0;
  color: var(--color-ink);
  font-size: var(--text-date);
  font-weight: var(--weight-medium);
}

.notice-severity {
  flex: 0 0 auto;
  color: var(--color-primary);
  font-size: 9px;
  font-weight: var(--weight-medium);
  letter-spacing: 0.5px;
  text-transform: uppercase;
}

.notice.is-warning .notice-severity {
  color: var(--color-warning-strong);
}

.notice.is-critical .notice-severity {
  color: var(--color-danger);
}

.notice-body {
  margin-top: 3px;
  color: var(--color-graphite);
  font-size: var(--text-date);
  line-height: 1.5;
  white-space: pre-line;
}
</style>
