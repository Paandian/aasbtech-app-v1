<script setup lang="ts">
import { useQuery } from '@tanstack/vue-query';
import { computed } from 'vue';
import { RouterLink } from 'vue-router';

import { getAdminOverview } from '../../api/admin';
import { ApiError } from '../../api/client';
import AdminNavIcon from '../../components/AdminNavIcon.vue';
import AdminPageHeader from '../../components/AdminPageHeader.vue';
import AdminPanel from '../../components/AdminPanel.vue';
import { formatQuantity, formatTimestamp } from '../../lib/format';
import { useAuthStore } from '../../stores/auth';

import type { AdminNavIconName } from '../../lib/adminIcons';
import type { AdminTone } from '../../lib/adminUi';

const auth = useAuthStore();

const canUsers = computed(() => auth.hasPermission('admin.users'));
const canMasterData = computed(() => auth.hasPermission('admin.masterdata'));
const canAudit = computed(() => auth.hasPermission('admin.audit'));
const canIntegrations = computed(() => auth.hasPermission('integration.view'));
const isSuper = computed(() => auth.user?.roles.includes('super_admin') ?? false);

const { data, isPending, isError, error, refetch, isFetching } = useQuery({
  queryKey: ['admin', 'overview'],
  queryFn: getAdminOverview,
});

type MetricCard = {
  label: string;
  value: string;
  hint: string;
  icon: AdminNavIconName;
  tone: AdminTone;
};

const cards = computed<MetricCard[]>(() => {
  const overview = data.value;
  if (!overview) return [];

  return [
    {
      label: 'Users',
      value: formatQuantity(overview.users.active),
      hint: `${formatQuantity(overview.users.total)} total`,
      icon: 'users',
      tone: 'violet',
    },
    {
      label: 'Branches',
      value: formatQuantity(overview.branches.active),
      hint: `${formatQuantity(overview.branches.total)} total`,
      icon: 'building',
      tone: 'green',
    },
    {
      label: 'Departments',
      value: formatQuantity(overview.departments.active),
      hint: `${formatQuantity(overview.departments.total)} total`,
      icon: 'network',
      tone: 'teal',
    },
    {
      label: 'Insurers',
      value: formatQuantity(overview.insurers.active),
      hint: `${formatQuantity(overview.insurers.total)} total`,
      icon: 'briefcase',
      tone: 'amber',
    },
    {
      label: 'Active casefiles',
      value: formatQuantity(overview.casefiles.active),
      hint: 'Open files in the working queue',
      icon: 'clipboard',
      tone: 'blue',
    },
    {
      label: 'Archived casefiles',
      value: formatQuantity(overview.casefiles.archived),
      hint: 'Closed or cancelled',
      icon: 'archive',
      tone: 'slate',
    },
    {
      label: 'Integration rows',
      value: formatQuantity(overview.integration_rows.pending),
      hint: 'Pending review',
      icon: 'plug',
      tone: 'rose',
    },
    {
      label: 'Failed jobs',
      value: formatQuantity(overview.jobs.failed_last_24h),
      hint: 'Last 24 hours',
      icon: 'activity',
      tone: 'rose',
    },
    {
      label: 'Documents',
      value: formatQuantity(overview.documents.missing_bytes),
      hint: 'Missing bytes on disk',
      icon: 'file',
      tone: 'blue',
    },
  ];
});

const workerLastRun = computed(() => data.value?.worker_last_run ?? null);

const errorMessage = computed(() => {
  const value = error.value;
  if (value instanceof ApiError && value.code === 'FORBIDDEN') {
    return 'Your role does not have access to administration.';
  }
  return value instanceof Error ? value.message : 'Could not load the overview.';
});
</script>

<template>
  <AdminPageHeader
    title="Overview"
    lede="Real tenant counts and the state of the service. Every number here comes from the database, not a sample."
  />

  <div class="admin-stack">
    <div v-if="isError" class="admin-state is-error" role="alert">
      <p>{{ errorMessage }}</p>
      <div>
        <button class="btn btn-secondary btn-sm" type="button" @click="refetch()">Try again</button>
      </div>
    </div>

    <template v-else>
      <section class="metric-grid" aria-label="Tenant counts">
        <template v-if="isPending">
          <article v-for="index in 9" :key="index" class="metric tone-neutral" aria-hidden="true">
            <div class="metric-head">
              <span class="admin-skeleton" style="width: 58%"></span>
            </div>
            <div class="metric-body">
              <span class="admin-skeleton" style="width: 34%; height: 22px"></span>
              <span class="admin-skeleton" style="width: 48%; margin-top: 6px"></span>
            </div>
          </article>
        </template>
        <template v-else>
          <article v-for="card in cards" :key="card.label" class="metric" :class="`tone-${card.tone}`">
            <div class="metric-head">
              <span class="metric-icon">
                <AdminNavIcon :name="card.icon" />
              </span>
              <span class="metric-label">{{ card.label }}</span>
            </div>
            <div class="metric-body">
              <span class="metric-value">{{ card.value }}</span>
              <span class="metric-hint">{{ card.hint }}</span>
            </div>
          </article>
        </template>
      </section>

      <div class="overview-split" :class="{ 'is-busy': isFetching }">
        <AdminPanel title="Quick links" subtitle="Every module your role can open." icon="overview" tone="blue">
          <div class="quick-links">
            <RouterLink v-if="canUsers" class="quick-link tone-violet" :to="{ name: 'admin-users' }">
              <span class="quick-icon"><AdminNavIcon name="users" /></span>
              <span class="quick-copy">
                <span class="quick-title">Users &amp; access</span>
                <span class="quick-sub">Create people, grant roles and scope them to branches.</span>
              </span>
            </RouterLink>
            <RouterLink v-if="canUsers" class="quick-link tone-violet" :to="{ name: 'admin-roles' }">
              <span class="quick-icon"><AdminNavIcon name="shield" /></span>
              <span class="quick-copy">
                <span class="quick-title">Roles</span>
                <span class="quick-sub">The seeded role bundles and the permissions each one carries.</span>
              </span>
            </RouterLink>
            <RouterLink v-if="canMasterData" class="quick-link tone-green" :to="{ name: 'admin-branches' }">
              <span class="quick-icon"><AdminNavIcon name="building" /></span>
              <span class="quick-copy">
                <span class="quick-title">Organisation</span>
                <span class="quick-sub">Branches, departments, classifications, states and districts.</span>
              </span>
            </RouterLink>
            <RouterLink v-if="canAudit" class="quick-link tone-rose" :to="{ name: 'admin-audit' }">
              <span class="quick-icon"><AdminNavIcon name="clipboard" /></span>
              <span class="quick-copy">
                <span class="quick-title">Audit</span>
                <span class="quick-sub">Security, administration and casefile events across the tenant.</span>
              </span>
            </RouterLink>
            <RouterLink v-if="canIntegrations" class="quick-link tone-teal" :to="{ name: 'admin-integrations' }">
              <span class="quick-icon"><AdminNavIcon name="plug" /></span>
              <span class="quick-copy">
                <span class="quick-title">Integrations</span>
                <span class="quick-sub">Merimen batches and the rows waiting for a decision.</span>
              </span>
            </RouterLink>
            <RouterLink v-if="isSuper" class="quick-link tone-slate" :to="{ name: 'admin-settings' }">
              <span class="quick-icon"><AdminNavIcon name="settings" /></span>
              <span class="quick-copy">
                <span class="quick-title">System settings</span>
                <span class="quick-sub">Maintenance, email transport, jobs, sessions and storage health.</span>
              </span>
            </RouterLink>
          </div>
        </AdminPanel>

        <AdminPanel title="System" subtitle="Live worker and database state." icon="activity" tone="teal">
          <template v-if="isSuper" #badge>
            <span class="pill-super">Super admin only</span>
          </template>
          <dl class="admin-kv">
            <dt>Database</dt>
            <dd>Reachable — this overview was read from it.</dd>
            <dt>Worker last run</dt>
            <dd v-if="workerLastRun">
              {{ workerLastRun.job_code }} · {{ workerLastRun.status }} ·
              {{ formatTimestamp(workerLastRun.started_at) }}
            </dd>
            <dd v-else>No worker run recorded.</dd>
            <dt>Generated</dt>
            <dd>{{ data ? formatTimestamp(data.generated_at) : '—' }}</dd>
          </dl>
        </AdminPanel>
      </div>
    </template>
  </div>
</template>

<style scoped>
.overview-split {
  display: grid;
  grid-template-columns: minmax(0, 1.3fr) minmax(0, 1fr);
  gap: var(--space-16);
  align-items: start;
}

.overview-split.is-busy {
  opacity: 0.75;
}

.quick-links {
  display: grid;
  gap: 6px;
}

.quick-link {
  display: grid;
  grid-template-columns: 30px minmax(0, 1fr);
  gap: var(--space-10);
  align-items: start;
  padding: 8px;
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

.quick-icon {
  display: grid;
  width: 30px;
  height: 30px;
  place-items: center;
  border-radius: 8px;
  background: var(--tone-wash, var(--color-info-wash));
  box-shadow: inset 0 0 0 1px var(--tone-border, #d6e6f5);
  color: var(--tone, var(--color-primary));
}

.quick-copy {
  display: grid;
  gap: 1px;
  min-width: 0;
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

.pill-super {
  display: inline-flex;
  align-items: center;
  height: 18px;
  padding: 0 7px;
  border-radius: var(--radius-pill);
  background: var(--color-warning-wash);
  color: var(--color-warning-strong);
  font-size: 9px;
  font-weight: var(--weight-medium);
  letter-spacing: 0.3px;
  text-transform: uppercase;
}

@media (max-width: 1000px) {
  .overview-split {
    grid-template-columns: minmax(0, 1fr);
  }
}
</style>
