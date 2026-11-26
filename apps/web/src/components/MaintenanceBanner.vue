<script setup lang="ts">
import { useQuery } from '@tanstack/vue-query';
import { computed } from 'vue';

import { getPublicMaintenance } from '../api/public';
import { formatTimestamp } from '../lib/format';

/**
 * The banner both the sign-in page and the signed-in shell show. It is the visible half of the maintenance switch; the
 * API guard is the other half. Polling every 30 seconds is enough for a short maintenance window.
 */
const { data } = useQuery({
  queryKey: ['public', 'maintenance'],
  queryFn: getPublicMaintenance,
  refetchInterval: 30_000,
  retry: 1,
});

const active = computed(() => data.value?.active ?? false);
const until = computed(() => data.value?.ends_at ?? null);
</script>

<template>
  <div v-if="active" class="maintenance-banner" role="status">
    <span class="maintenance-dot" aria-hidden="true"></span>
    <span class="maintenance-copy">
      <strong>Maintenance in progress.</strong>
      {{ data?.message }}
    </span>
    <span v-if="until" class="maintenance-time">Expected back {{ formatTimestamp(until) }}</span>
  </div>
</template>

<style scoped>
.maintenance-banner {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-8) var(--space-12);
  padding: 9px var(--space-24);
  border-bottom: 1px solid #f3dfbe;
  background: var(--color-warning-wash);
  color: var(--color-warning-strong);
  font-size: var(--text-date);
}

.maintenance-dot {
  width: 7px;
  height: 7px;
  flex: 0 0 auto;
  border-radius: 50%;
  background: var(--color-warning);
}

.maintenance-copy {
  min-width: 0;
}

.maintenance-copy strong {
  font-weight: var(--weight-medium);
}

.maintenance-time {
  margin-left: auto;
  white-space: nowrap;
}

@media (max-width: 640px) {
  .maintenance-banner {
    padding-inline: var(--space-16);
  }

  .maintenance-time {
    margin-left: 15px;
  }
}
</style>
