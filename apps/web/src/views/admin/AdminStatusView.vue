<script setup lang="ts">
import { useQuery } from '@tanstack/vue-query';
import { computed, ref } from 'vue';

import { getAdminStatus } from '../../api/admin';
import AdminPageHeader from '../../components/AdminPageHeader.vue';
import AdminPanel from '../../components/AdminPanel.vue';
import { formatQuantity, formatTimestamp } from '../../lib/format';

const { data, isPending, isError, error, refetch, isFetching } = useQuery({
  queryKey: ['admin', 'status'],
  queryFn: getAdminStatus,
  refetchInterval: 15_000,
});

const refreshing = ref(false);

async function refresh(): Promise<void> {
  refreshing.value = true;
  try {
    await refetch();
  } finally {
    refreshing.value = false;
  }
}

const worker = computed(() => data.value?.worker_last_run ?? null);
const outbox = computed(() => data.value?.outbox ?? null);
const backlog = computed(() => (outbox.value ? outbox.value.queued + outbox.value.failed : 0));

const metrics = computed(() => {
  const value = data.value;
  if (!value) return [];
  return [
    { label: 'Uptime', value: `${formatQuantity(value.api.uptime_s)}s`, hint: 'Process uptime', tone: 'green' },
    {
      label: 'DB latency',
      value: value.db.latency_ms === null ? '—' : `${formatQuantity(value.db.latency_ms)} ms`,
      hint: value.db.status === 'ok' ? 'SELECT 1' : 'Database unavailable',
      tone: value.db.status === 'ok' ? 'blue' : 'rose',
    },
    { label: 'Outbox backlog', value: formatQuantity(backlog.value), hint: 'Queued + failed', tone: 'amber' },
    {
      label: 'Documents',
      value: formatQuantity(value.documents.total),
      hint: `${formatQuantity(value.documents.missing_bytes)} missing bytes`,
      tone: 'slate',
    },
  ];
});
</script>

<template>
  <AdminPageHeader
    title="System status"
    lede="Live API, database, worker and outbox state. Refreshes every 15 seconds; the refresh button asks now."
  >
    <template #actions>
      <button class="btn btn-secondary" type="button" :disabled="refreshing || isFetching" @click="refresh">
        {{ refreshing || isFetching ? 'Refreshing…' : 'Refresh' }}
      </button>
    </template>
  </AdminPageHeader>

  <div class="admin-stack">
    <div v-if="isError" class="admin-state is-error" role="alert">
      <p>{{ error instanceof Error ? error.message : 'Could not load system status.' }}</p>
      <div>
        <button class="btn btn-secondary btn-sm" type="button" @click="refetch()">Try again</button>
      </div>
    </div>

    <template v-else>
      <div v-if="data && data.db.status === 'error'" class="admin-banner is-error" role="alert">
        The API is running but the database check failed. Settings, documents and jobs may be unavailable.
      </div>

      <section v-if="isPending" class="metric-grid" aria-hidden="true">
        <article v-for="index in 4" :key="index" class="metric tone-neutral">
          <div class="metric-head"><span class="admin-skeleton" style="width: 55%"></span></div>
          <div class="metric-body"><span class="admin-skeleton" style="width: 40%; height: 22px"></span></div>
        </article>
      </section>
      <section v-else class="metric-grid is-four" aria-label="System metrics">
        <article v-for="metric in metrics" :key="metric.label" class="metric" :class="`tone-${metric.tone}`">
          <div class="metric-head">
            <span class="metric-label">{{ metric.label }}</span>
          </div>
          <div class="metric-body">
            <span class="metric-value">{{ metric.value }}</span>
            <span class="metric-hint">{{ metric.hint }}</span>
          </div>
        </article>
      </section>

      <div class="status-split">
        <AdminPanel title="Service" subtitle="API process and database." icon="activity" tone="green">
          <dl v-if="data" class="admin-kv">
            <dt>API</dt>
            <dd>{{ data.api.status === 'ok' ? 'Healthy' : data.api.status }} · Node {{ data.api.node }}</dd>
            <dt>Release</dt>
            <dd class="mono">{{ data.api.release }}</dd>
            <dt>Database</dt>
            <dd>{{ data.db.status === 'ok' ? `Reachable · ${String(data.db.latency_ms)} ms` : 'Error' }}</dd>
            <dt>Generated</dt>
            <dd>{{ formatTimestamp(data.generated_at) }}</dd>
          </dl>
        </AdminPanel>

        <AdminPanel
          title="Worker & outbox"
          subtitle="The last worker batch and the current queue."
          icon="refresh"
          tone="blue"
        >
          <dl v-if="data" class="admin-kv">
            <dt>Worker last run</dt>
            <dd v-if="worker">
              {{ worker.job_code }} · {{ worker.status }} · {{ formatTimestamp(worker.started_at) }}
            </dd>
            <dd v-else>No worker run recorded.</dd>
            <dt>Queued</dt>
            <dd>{{ outbox ? formatQuantity(outbox.queued) : '—' }}</dd>
            <dt>Failed</dt>
            <dd>{{ outbox ? formatQuantity(outbox.failed) : '—' }}</dd>
            <dt>Sending</dt>
            <dd>{{ outbox ? formatQuantity(outbox.sending) : '—' }}</dd>
            <dt>Sent — 24h</dt>
            <dd>{{ outbox ? formatQuantity(outbox.sent_24h) : '—' }}</dd>
            <dt>Documents</dt>
            <dd>{{ data ? formatQuantity(data.documents.total) : '—' }}</dd>
          </dl>
        </AdminPanel>
      </div>
    </template>
  </div>
</template>

<style scoped>
.status-split {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: var(--space-16);
  align-items: start;
}

@media (max-width: 1000px) {
  .status-split {
    grid-template-columns: minmax(0, 1fr);
  }
}
</style>
