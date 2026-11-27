<script setup lang="ts">
import { useQuery, useQueryClient } from '@tanstack/vue-query';
import { computed, ref, watch } from 'vue';

import { getAdminJobs, retryAdminOutbox } from '../../api/admin';
import AdminPageHeader from '../../components/AdminPageHeader.vue';
import AdminPanel from '../../components/AdminPanel.vue';
import AppDialog from '../../components/AppDialog.vue';
import { formatQuantity, formatTimestamp } from '../../lib/format';

import type { AdminJobRun, AdminJobStatus, AdminOutboxRow } from '@aasb/contracts';

const queryClient = useQueryClient();

const status = ref<'all' | AdminJobStatus>('all');
const jobCode = ref('');
const page = ref(1);
const pageSize = ref(25);

watch([status, jobCode], () => {
  page.value = 1;
});
watch(pageSize, () => {
  page.value = 1;
});

const filters = computed(() => ({
  page: page.value,
  page_size: pageSize.value,
  ...(status.value === 'all' ? {} : { status: status.value }),
  ...(jobCode.value.trim() ? { job_code: jobCode.value.trim() } : {}),
}));

const { data, isPending, isError, error, refetch, isFetching } = useQuery({
  queryKey: computed(() => ['admin', 'jobs', filters.value]),
  queryFn: () => getAdminJobs(filters.value),
});

const runs = computed(() => data.value?.runs.data ?? []);
const total = computed(() => data.value?.runs.meta.total ?? 0);
const totalPages = computed(() => Math.max(1, Math.ceil(total.value / pageSize.value)));
const outbox = computed(() => data.value?.outbox ?? { queued: 0, failed: 0, sending: 0, sent_24h: 0 });
const failedRows = computed(() => data.value?.failed_rows ?? []);

const metrics = computed(() => [
  { label: 'Queued', value: outbox.value.queued, hint: 'Waiting for the worker', tone: 'blue' },
  { label: 'Failed', value: outbox.value.failed, hint: 'Retry from the table below', tone: 'rose' },
  { label: 'Sending', value: outbox.value.sending, hint: 'Claimed by a worker', tone: 'amber' },
  { label: 'Sent — 24h', value: outbox.value.sent_24h, hint: 'Delivered in the last day', tone: 'green' },
]);

function goToPage(target: number): void {
  page.value = Math.min(Math.max(1, target), totalPages.value);
}

function duration(ms: number | null): string {
  if (ms === null) return 'Running';
  if (ms < 1000) return `${String(ms)} ms`;
  return `${(ms / 1000).toFixed(1)} s`;
}

/* Job detail ---------------------------------------------------------------------------------------------------- */

const detail = ref<AdminJobRun | null>(null);

function openRun(run: AdminJobRun): void {
  detail.value = run;
}

function statsText(value: unknown): string {
  if (value === null || value === undefined) return '';
  return JSON.stringify(value, null, 2);
}

/* Outbox retry -------------------------------------------------------------------------------------------------- */

const retryRow = ref<AdminOutboxRow | null>(null);
const retrying = ref(false);
const retryError = ref('');
const banner = ref('');

function openRetry(row: AdminOutboxRow): void {
  retryRow.value = row;
  retryError.value = '';
}

function closeRetry(): void {
  if (retrying.value) return;
  retryRow.value = null;
}

async function confirmRetry(): Promise<void> {
  const row = retryRow.value;
  if (!row || retrying.value) return;
  retrying.value = true;
  retryError.value = '';
  try {
    await retryAdminOutbox(row.id);
    retryRow.value = null;
    banner.value = `Outbox row #${String(row.id)} requeued. The worker will pick it up on its next poll.`;
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['admin', 'jobs'] }),
      queryClient.invalidateQueries({ queryKey: ['admin', 'status'] }),
      queryClient.invalidateQueries({ queryKey: ['admin', 'overview'] }),
    ]);
  } catch (value) {
    retryError.value = value instanceof Error ? value.message : 'Could not requeue the row.';
  } finally {
    retrying.value = false;
  }
}
</script>

<template>
  <AdminPageHeader
    title="Jobs & outbox"
    lede="Worker runs and the email outbox. Job definitions stay in code; this page retries a failed delivery and shows the queue."
  />

  <div class="admin-stack">
    <div v-if="banner" class="admin-banner is-success" role="status">
      <span>{{ banner }}</span>
      <button class="btn-link" type="button" @click="banner = ''">Dismiss</button>
    </div>

    <section class="metric-grid is-four" aria-label="Outbox totals">
      <article v-for="metric in metrics" :key="metric.label" class="metric" :class="`tone-${metric.tone}`">
        <div class="metric-head">
          <span class="metric-label">{{ metric.label }}</span>
        </div>
        <div class="metric-body">
          <span class="metric-value">{{ formatQuantity(metric.value) }}</span>
          <span class="metric-hint">{{ metric.hint }}</span>
        </div>
      </article>
    </section>

    <div v-if="isError" class="admin-state is-error" role="alert">
      <p>{{ error instanceof Error ? error.message : 'Could not load the jobs.' }}</p>
      <div>
        <button class="btn btn-secondary btn-sm" type="button" @click="refetch()">Try again</button>
      </div>
    </div>

    <template v-else>
      <AdminPanel
        title="Failed outbox rows"
        subtitle="Requeue a failed email after its cause is fixed."
        icon="refresh"
        tone="rose"
        flush
      >
        <template #badge>
          <span class="admin-chip">{{ formatQuantity(failedRows.length) }}</span>
        </template>

        <div v-if="failedRows.length === 0" class="admin-empty">No failed email rows. The worker's queue is clear.</div>
        <div v-else class="admin-table-wrap">
          <table class="admin-table">
            <colgroup>
              <col style="width: 22%" />
              <col style="width: 15%" />
              <col style="width: 9%" />
              <col style="width: 26%" />
              <col style="width: 15%" />
              <col style="width: 13%" />
            </colgroup>
            <thead>
              <tr>
                <th scope="col">Recipient</th>
                <th scope="col">Template</th>
                <th scope="col">Attempts</th>
                <th scope="col">Last error</th>
                <th scope="col">Scheduled</th>
                <th scope="col"></th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="row in failedRows" :key="row.id">
                <td data-label="Recipient">
                  <div class="cell-strong">{{ row.user_name ?? `User #${String(row.user_id)}` }}</div>
                  <div class="cell-sub">{{ row.user_email ?? 'No email address' }}</div>
                </td>
                <td data-label="Template">
                  <span class="mono">{{ row.template_code }}</span>
                </td>
                <td data-label="Attempts">{{ row.attempts }}</td>
                <td data-label="Last error" class="job-error">{{ row.last_error ?? '—' }}</td>
                <td data-label="Scheduled">{{ formatTimestamp(row.scheduled_at) }}</td>
                <td data-label="Action">
                  <button class="btn btn-secondary btn-xs" type="button" @click="openRetry(row)">Retry</button>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </AdminPanel>

      <AdminPanel
        title="Job runs"
        subtitle="One row per worker batch; job definitions are code."
        icon="activity"
        tone="blue"
        flush
      >
        <template #badge>
          <span class="admin-chip">{{ formatQuantity(total) }} runs</span>
        </template>

        <div class="admin-toolbar is-inset">
          <label class="admin-search-wrap">
            <svg class="admin-search-icon" viewBox="0 0 24 24" aria-hidden="true">
              <circle cx="11" cy="11" r="6" />
              <path d="m16 16 5 5" />
            </svg>
            <span class="visually-hidden">Filter by job code</span>
            <input
              v-model.lazy="jobCode"
              class="input admin-search"
              type="search"
              placeholder="outbox.email"
              autocomplete="off"
            />
          </label>
          <select v-model="status" class="input admin-select" aria-label="Filter by job status">
            <option value="all">All statuses</option>
            <option value="RUNNING">Running</option>
            <option value="OK">OK</option>
            <option value="FAILED">Failed</option>
          </select>
        </div>

        <div class="admin-table-wrap" :class="{ 'is-busy': isFetching }">
          <table class="admin-table">
            <colgroup>
              <col style="width: 24%" />
              <col style="width: 11%" />
              <col style="width: 19%" />
              <col style="width: 10%" />
              <col style="width: 36%" />
            </colgroup>
            <thead>
              <tr>
                <th scope="col">Job</th>
                <th scope="col">Status</th>
                <th scope="col">Started</th>
                <th scope="col">Duration</th>
                <th scope="col">Stats / error</th>
              </tr>
            </thead>
            <tbody v-if="isPending">
              <tr v-for="index in 5" :key="index" aria-hidden="true">
                <td colspan="5"><span class="admin-skeleton" style="width: 70%"></span></td>
              </tr>
            </tbody>
            <tbody v-else-if="runs.length === 0">
              <tr>
                <td colspan="5" class="admin-empty">No job runs match these filters.</td>
              </tr>
            </tbody>
            <tbody v-else>
              <tr v-for="run in runs" :key="run.id" tabindex="0" @click="openRun(run)" @keydown.enter="openRun(run)">
                <td data-label="Job">
                  <span class="mono cell-strong">{{ run.job_code }}</span>
                </td>
                <td data-label="Status">
                  <span class="job-status" :class="`is-${run.status.toLowerCase()}`">{{ run.status }}</span>
                </td>
                <td data-label="Started">{{ formatTimestamp(run.started_at) }}</td>
                <td data-label="Duration">{{ duration(run.duration_ms) }}</td>
                <td data-label="Stats / error" class="job-error">
                  {{ run.error ?? (run.stats ? 'View stats' : '—') }}
                </td>
              </tr>
            </tbody>
          </table>
        </div>

        <template #footer>
          <div class="admin-footer">
            <span>{{ formatQuantity(total) }} job runs</span>
            <div class="admin-pager">
              <label class="page-size">
                <span>Rows</span>
                <select v-model.number="pageSize" class="input input-size">
                  <option :value="25">25</option>
                  <option :value="50">50</option>
                  <option :value="100">100</option>
                </select>
              </label>
              <button class="btn btn-secondary btn-xs" type="button" :disabled="page <= 1" @click="goToPage(1)">
                « First
              </button>
              <button class="btn btn-secondary btn-xs" type="button" :disabled="page <= 1" @click="goToPage(page - 1)">
                Previous
              </button>
              <span class="page-label">Page {{ page }} of {{ totalPages }}</span>
              <button
                class="btn btn-secondary btn-xs"
                type="button"
                :disabled="page >= totalPages"
                @click="goToPage(page + 1)"
              >
                Next
              </button>
              <button
                class="btn btn-secondary btn-xs"
                type="button"
                :disabled="page >= totalPages"
                @click="goToPage(totalPages)"
              >
                Last »
              </button>
            </div>
          </div>
        </template>
      </AdminPanel>
    </template>
  </div>

  <AppDialog
    v-if="detail"
    :title="detail.job_code"
    :subtitle="`${detail.status} · ${formatTimestamp(detail.started_at)}`"
    tone="info"
    wide
    @close="detail = null"
  >
    <section class="admin-form-section tone-blue">
      <header class="admin-form-section-head"><h3>Run</h3></header>
      <div class="admin-form-section-body">
        <dl class="admin-kv">
          <dt>Status</dt>
          <dd>{{ detail.status }}</dd>
          <dt>Started</dt>
          <dd>{{ formatTimestamp(detail.started_at) }}</dd>
          <dt>Finished</dt>
          <dd>{{ detail.finished_at ? formatTimestamp(detail.finished_at) : 'Still running' }}</dd>
          <dt>Duration</dt>
          <dd>{{ duration(detail.duration_ms) }}</dd>
        </dl>
      </div>
    </section>

    <section v-if="detail.stats !== null" class="admin-form-section tone-green">
      <header class="admin-form-section-head"><h3>Stats</h3></header>
      <div class="admin-form-section-body">
        <pre class="job-json">{{ statsText(detail.stats) }}</pre>
      </div>
    </section>

    <section v-if="detail.error" class="admin-form-section tone-rose">
      <header class="admin-form-section-head"><h3>Error</h3></header>
      <div class="admin-form-section-body">
        <pre class="job-json">{{ detail.error }}</pre>
      </div>
    </section>
  </AppDialog>

  <AppDialog
    v-if="retryRow"
    title="Retry outbox email"
    subtitle="The worker will deliver it on its next poll."
    tone="warning"
    @close="closeRetry"
  >
    <p>
      Requeue <strong>{{ retryRow.template_code }}</strong> to
      <strong>{{ retryRow.user_email ?? `user #${String(retryRow.user_id)}` }}</strong>?
    </p>
    <p class="form-note">The attempt counter resets. If the underlying cause is still present it will fail again.</p>
    <p v-if="retryRow.last_error" class="job-json">{{ retryRow.last_error }}</p>
    <p v-if="retryError" class="form-error" role="alert">{{ retryError }}</p>

    <template #footer>
      <button class="btn btn-secondary" type="button" :disabled="retrying" @click="closeRetry">Cancel</button>
      <button class="btn btn-primary" type="button" :disabled="retrying" @click="confirmRetry">
        {{ retrying ? 'Requeueing…' : 'Requeue email' }}
      </button>
    </template>
  </AppDialog>
</template>

<style scoped>
.job-status {
  display: inline-flex;
  align-items: center;
  height: 19px;
  padding: 0 7px;
  border-radius: var(--radius-pill);
  font-size: 10px;
  font-weight: var(--weight-medium);
  letter-spacing: 0.3px;
}

.job-status.is-ok {
  background: var(--color-success-wash);
  color: var(--color-success);
}

.job-status.is-failed {
  background: var(--color-danger-wash);
  color: var(--color-danger);
}

.job-status.is-running {
  background: var(--color-info-wash);
  color: var(--color-primary);
}

.job-error {
  max-width: 360px;
  overflow-wrap: anywhere;
}

.job-json {
  max-height: 240px;
  overflow: auto;
  padding: var(--space-10) var(--space-12);
  border: 1px solid var(--color-hairline);
  border-radius: var(--radius-inner);
  margin: 0;
  background: var(--color-mist-panel);
  font-family: var(--font-mono);
  font-size: 11px;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}

.input-size {
  width: 66px;
  height: 26px;
  padding: 0 4px;
  font-size: 11px;
}

.page-size {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}

.page-label {
  padding: 0 6px;
  white-space: nowrap;
}

.admin-table-wrap.is-busy {
  opacity: 0.65;
  transition: opacity 120ms ease;
}
</style>
