<script setup lang="ts">
import { useQuery } from '@tanstack/vue-query';
import { computed } from 'vue';
import { RouterLink } from 'vue-router';

import { getAdminSettings } from '../../api/admin';
import AdminPageHeader from '../../components/AdminPageHeader.vue';
import AdminPanel from '../../components/AdminPanel.vue';
import AdminSettingsGroup from '../../components/AdminSettingsGroup.vue';
import { formatQuantity, formatTimestamp } from '../../lib/format';

const { data, isPending, isError, error, refetch } = useQuery({
  queryKey: ['admin', 'settings'],
  queryFn: getAdminSettings,
});

const effective = computed(() => data.value?.effective ?? null);
const maintenance = computed(() => data.value?.maintenance ?? null);

const maintenanceLabel = computed(() => {
  const state = maintenance.value;
  if (!state) return '—';
  if (state.state === 'active') return 'Active now';
  if (state.state === 'scheduled') return 'Scheduled';
  if (state.state === 'expired') return 'Window ended';
  return 'Off';
});
</script>

<template>
  <AdminPageHeader
    title="Settings"
    lede="Deployment-owned policy is shown read-only here. Operational toggles live on Maintenance, Email, Claim settings, Notifications and Scheduled jobs."
  />

  <div class="admin-stack">
    <div v-if="isError" class="admin-state is-error" role="alert">
      <p>{{ error instanceof Error ? error.message : 'Could not load the settings.' }}</p>
      <div>
        <button class="btn btn-secondary btn-sm" type="button" @click="refetch()">Try again</button>
      </div>
    </div>

    <template v-else>
      <div class="settings-split">
        <AdminPanel
          title="Session policy"
          subtitle="Environment-owned; shown here so support can confirm the values."
          icon="shield"
          tone="slate"
        >
          <div v-if="isPending" class="admin-skeleton" style="width: 70%"></div>
          <dl v-else-if="effective" class="admin-kv">
            <dt>Access token</dt>
            <dd>{{ formatQuantity(effective.access_token_minutes) }} minutes</dd>
            <dt>Refresh token</dt>
            <dd>{{ formatQuantity(effective.refresh_days) }} days</dd>
            <dt>Password reset</dt>
            <dd>{{ formatQuantity(effective.password_reset_minutes) }} minutes</dd>
            <dt>Mail transport</dt>
            <dd>{{ effective.mail_transport === 'smtp' ? 'SMTP' : 'Log (development)' }}</dd>
            <dt>Mail sender</dt>
            <dd class="mono">{{ effective.mail_from }}</dd>
            <dt>Release</dt>
            <dd class="mono">{{ effective.release }}</dd>
            <dt>Node</dt>
            <dd class="mono">{{ effective.node }}</dd>
            <dt>Last settings change</dt>
            <dd>{{ data?.updated_at ? formatTimestamp(data.updated_at) : 'Never' }}</dd>
          </dl>
        </AdminPanel>

        <AdminPanel
          title="Operational shortcuts"
          subtitle="Maintenance, email and claim timing."
          icon="settings"
          tone="blue"
        >
          <div class="settings-links">
            <RouterLink class="quick-link tone-amber" :to="{ name: 'admin-maintenance' }">
              <span class="quick-copy">
                <span class="quick-title">Maintenance</span>
                <span class="quick-sub"
                  >Toggle the service, set the message and the window. Currently: {{ maintenanceLabel }}.</span
                >
              </span>
            </RouterLink>
            <RouterLink class="quick-link tone-teal" :to="{ name: 'admin-email' }">
              <span class="quick-copy">
                <span class="quick-title">Email</span>
                <span class="quick-sub">Inspect the active transport and send a test message.</span>
              </span>
            </RouterLink>
            <RouterLink class="quick-link tone-violet" :to="{ name: 'admin-claim-settings' }">
              <span class="quick-copy">
                <span class="quick-title">Claim settings</span>
                <span class="quick-sub">Manager and payroll review windows for the monthly claim workflow.</span>
              </span>
            </RouterLink>
          </div>
        </AdminPanel>
      </div>

      <AdminSettingsGroup
        group="notifications"
        title="Notifications"
        subtitle="The global bell and email notifications are queued only while this switch is on."
        icon="activity"
        tone="green"
      />

      <AdminSettingsGroup
        group="jobs"
        title="Scheduled jobs"
        subtitle="Merimen ingestion and the midnight TAT digest are off until UAT is complete."
        icon="activity"
        tone="amber"
      />
    </template>
  </div>
</template>

<style scoped>
.settings-split {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 0.8fr);
  gap: var(--space-16);
  align-items: start;
}

.settings-links {
  display: grid;
  gap: 6px;
}

.quick-link {
  display: block;
  padding: 9px 10px;
  border: 1px solid transparent;
  border-radius: var(--radius-inner);
  text-decoration: none;
  transition:
    background 140ms var(--ease-out),
    border-color 140ms var(--ease-out);
}

.quick-link:hover {
  border-color: var(--tone-border, var(--color-hairline));
  background: var(--tone-wash, var(--color-mist-panel));
}

.quick-copy {
  display: grid;
  gap: 1px;
}

.quick-title {
  color: var(--tone-ink, var(--color-primary));
  font-size: var(--text-ui);
  font-weight: var(--weight-medium);
}

.quick-sub {
  color: var(--color-ash-gray);
  font-size: var(--text-date);
  line-height: 1.45;
}

@media (max-width: 1000px) {
  .settings-split {
    grid-template-columns: minmax(0, 1fr);
  }
}
</style>
