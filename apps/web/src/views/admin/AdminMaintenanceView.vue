<script setup lang="ts">
import { useQuery } from '@tanstack/vue-query';
import { computed } from 'vue';

import { getAdminSettings } from '../../api/admin';
import AdminPageHeader from '../../components/AdminPageHeader.vue';
import AdminPanel from '../../components/AdminPanel.vue';
import AdminSettingsGroup from '../../components/AdminSettingsGroup.vue';
import { formatTimestamp } from '../../lib/format';

const { data } = useQuery({
  queryKey: ['admin', 'settings'],
  queryFn: getAdminSettings,
});

const state = computed(() => data.value?.maintenance ?? null);
const label = computed(() => {
  const value = state.value;
  if (!value) return '—';
  if (value.state === 'active') return 'Active now';
  if (value.state === 'scheduled') return 'Scheduled';
  if (value.state === 'expired') return 'Window ended';
  return 'Off';
});
const tone = computed(() => {
  const value = state.value;
  if (!value) return 'is-off';
  if (value.state === 'active') return 'is-live';
  if (value.state === 'scheduled') return 'is-scheduled';
  if (value.state === 'expired') return 'is-expired';
  return 'is-off';
});
</script>

<template>
  <AdminPageHeader
    title="Maintenance"
    lede="Pause normal API use while keeping sign-in, password reset and this settings page available. Super administrators always pass through."
  />

  <div class="admin-stack">
    <AdminPanel title="Current state" subtitle="What every signed-in user sees right now." icon="wrench" tone="amber">
      <div class="maintenance-state">
        <span class="maintenance-pill" :class="tone">{{ label }}</span>
        <span v-if="state" class="maintenance-message">{{ state.message }}</span>
      </div>
      <dl v-if="state" class="admin-kv">
        <dt>Window starts</dt>
        <dd>{{ state.starts_at ? formatTimestamp(state.starts_at) : 'Immediately when enabled' }}</dd>
        <dt>Window ends</dt>
        <dd>{{ state.ends_at ? formatTimestamp(state.ends_at) : 'No scheduled end' }}</dd>
        <dt>Sign-in availability</dt>
        <dd>Available; the sign-in page shows the maintenance message.</dd>
      </dl>
    </AdminPanel>

    <AdminSettingsGroup
      group="maintenance"
      title="Maintenance window"
      subtitle="The switch and window are audited. Saving takes effect within a few seconds."
      icon="wrench"
      tone="amber"
    />
  </div>
</template>

<style scoped>
.maintenance-state {
  display: grid;
  gap: var(--space-8);
  margin-bottom: var(--space-16);
}

.maintenance-pill {
  display: inline-flex;
  width: fit-content;
  align-items: center;
  height: 22px;
  padding: 0 9px;
  border-radius: var(--radius-pill);
  font-size: 10px;
  font-weight: var(--weight-medium);
  letter-spacing: 0.3px;
  text-transform: uppercase;
}

.maintenance-pill.is-live {
  background: var(--color-danger-wash);
  color: var(--color-danger);
}

.maintenance-pill.is-scheduled {
  background: var(--color-warning-wash);
  color: var(--color-warning-strong);
}

.maintenance-pill.is-expired {
  background: var(--color-chip-gray);
  color: var(--color-graphite);
}

.maintenance-pill.is-off {
  background: var(--color-success-wash);
  color: var(--color-success);
}

.maintenance-message {
  color: var(--color-graphite);
  font-size: var(--text-ui);
}
</style>
