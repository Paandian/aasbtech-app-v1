<script setup lang="ts">
import { useQuery, useQueryClient } from '@tanstack/vue-query';
import { computed, ref, watch } from 'vue';
import { RouterLink } from 'vue-router';

import {
  approveAdminIntegrationRow,
  getAdminIntegrationBatches,
  getAdminIntegrationRow,
  getAdminIntegrationRows,
  rejectAdminIntegrationRow,
} from '../../api/admin';
import AdminPageHeader from '../../components/AdminPageHeader.vue';
import AdminPanel from '../../components/AdminPanel.vue';
import AppDialog from '../../components/AppDialog.vue';
import { formatQuantity, formatTimestamp } from '../../lib/format';
import { useAuthStore } from '../../stores/auth';

import type { AdminIntegrationRow, AdminIntegrationRowDetail, AdminIntegrationRowStatus } from '@aasb/contracts';

const auth = useAuthStore();
const queryClient = useQueryClient();

const canApprove = computed(() => auth.hasPermission('integration.approve'));
const canOpenCasefile = computed(() => auth.hasPermission('casefile.read.all'));

/* Batches ------------------------------------------------------------------------------------------------------ */

const batchPage = ref(1);
const batchPageSize = 10;
const batchesQuery = useQuery({
  queryKey: computed(() => ['admin', 'integrations', 'batches', batchPage.value]),
  queryFn: () => getAdminIntegrationBatches({ page: batchPage.value, page_size: batchPageSize }),
});
const batches = computed(() => batchesQuery.data.value?.data ?? []);
const batchTotal = computed(() => batchesQuery.data.value?.meta.total ?? 0);
const batchPages = computed(() => Math.max(1, Math.ceil(batchTotal.value / batchPageSize)));

/* Rows --------------------------------------------------------------------------------------------------------- */

const selectedBatch = ref<number | null>(null);
const search = ref('');
const status = ref<'all' | AdminIntegrationRowStatus>('all');
const page = ref(1);
const pageSize = ref(25);
const banner = ref('');

watch([search, status, selectedBatch], () => {
  page.value = 1;
});
watch(pageSize, () => {
  page.value = 1;
});

const filters = computed(() => ({
  page: page.value,
  page_size: pageSize.value,
  ...(selectedBatch.value === null ? {} : { batch_id: selectedBatch.value }),
  ...(status.value === 'all' ? {} : { status: status.value }),
  ...(search.value.trim() ? { q: search.value.trim() } : {}),
}));

const rowsQuery = useQuery({
  queryKey: computed(() => ['admin', 'integrations', 'rows', filters.value]),
  queryFn: () => getAdminIntegrationRows(filters.value),
});

const rows = computed(() => rowsQuery.data.value?.data ?? []);
const total = computed(() => rowsQuery.data.value?.meta.total ?? 0);
const totalPages = computed(() => Math.max(1, Math.ceil(total.value / pageSize.value)));
const summary = computed(() => rowsQuery.data.value?.summary ?? { pending: 0, approved: 0, rejected: 0, error: 0 });
const showingFrom = computed(() => (total.value === 0 ? 0 : (page.value - 1) * pageSize.value + 1));
const showingTo = computed(() => Math.min(page.value * pageSize.value, total.value));
const isBusy = computed(() => batchesQuery.isFetching.value || rowsQuery.isFetching.value);

const metrics = computed(() => [
  { label: 'Pending', value: summary.value.pending, hint: 'Awaiting a decision', tone: 'amber' },
  { label: 'Approved', value: summary.value.approved, hint: 'Accepted into the casefile flow', tone: 'green' },
  { label: 'Rejected', value: summary.value.rejected, hint: 'Rejected with a reason', tone: 'rose' },
  { label: 'Errors', value: summary.value.error, hint: 'Parser or import failures', tone: 'slate' },
]);

function goToPage(target: number): void {
  page.value = Math.min(Math.max(1, target), totalPages.value);
}

function selectBatch(id: number): void {
  selectedBatch.value = selectedBatch.value === id ? null : id;
}

function onBatchSelect(event: Event): void {
  const value = (event.target as HTMLSelectElement).value;
  selectedBatch.value = value === '' ? null : Number(value);
}

const batchLabel = computed(() => {
  if (selectedBatch.value === null) return 'All batches';
  const batch = batches.value.find((row) => row.id === selectedBatch.value);
  return batch ? batch.file_name : `Batch #${String(selectedBatch.value)}`;
});

function rowStatusTone(value: AdminIntegrationRowStatus): string {
  if (value === 'APPROVED') return 'is-approved';
  if (value === 'REJECTED') return 'is-rejected';
  if (value === 'ERROR') return 'is-error';
  return 'is-pending';
}

function batchStatusTone(value: string): string {
  if (value === 'PARSED') return 'is-approved';
  if (value === 'RECEIVED') return 'is-pending';
  if (value === 'FAILED') return 'is-rejected';
  return 'is-error';
}

/* Detail and decisions ------------------------------------------------------------------------------------------- */

const detail = ref<AdminIntegrationRowDetail | null>(null);
const detailLoading = ref(false);
const detailError = ref('');

async function openDetail(row: AdminIntegrationRow): Promise<void> {
  detail.value = null;
  detailError.value = '';
  detailLoading.value = true;
  try {
    detail.value = await getAdminIntegrationRow(row.id);
  } catch (value) {
    detailError.value = value instanceof Error ? value.message : 'Could not load the row.';
  } finally {
    detailLoading.value = false;
  }
}

function closeDetail(): void {
  if (actionOpen.value || actionBusy.value) return;
  detail.value = null;
  detailError.value = '';
}

const actionOpen = ref(false);
const action = ref<'approve' | 'reject'>('approve');
const comment = ref('');
const actionBusy = ref(false);
const actionError = ref('');

function openAction(kind: 'approve' | 'reject'): void {
  action.value = kind;
  comment.value = '';
  actionError.value = '';
  actionOpen.value = true;
}

function closeAction(): void {
  if (actionBusy.value) return;
  actionOpen.value = false;
}

async function confirmAction(): Promise<void> {
  const row = detail.value;
  if (!row || actionBusy.value) return;
  if (action.value === 'reject' && !comment.value.trim()) {
    actionError.value = 'A reason is required to reject a row.';
    return;
  }

  actionBusy.value = true;
  actionError.value = '';
  try {
    const updated =
      action.value === 'approve'
        ? await approveAdminIntegrationRow(row.id, comment.value.trim() ? { comment: comment.value.trim() } : {})
        : await rejectAdminIntegrationRow(row.id, { comment: comment.value.trim() });
    detail.value = updated;
    actionOpen.value = false;
    banner.value =
      action.value === 'approve'
        ? `Row ${row.external_case_id} approved${updated.casefile_reference ? ` and linked to ${updated.casefile_reference}` : ''}.`
        : `Row ${row.external_case_id} rejected.`;
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['admin', 'integrations'] }),
      queryClient.invalidateQueries({ queryKey: ['admin', 'overview'] }),
      queryClient.invalidateQueries({ queryKey: ['admin', 'audit'] }),
    ]);
  } catch (value) {
    actionError.value = value instanceof Error ? value.message : 'Could not update the row.';
  } finally {
    actionBusy.value = false;
  }
}
</script>

<template>
  <AdminPageHeader
    title="Integrations"
    lede="Merimen batches and the pending-row review queue. Approving links a matching casefile by claim number; it does not create one. The SFTP scheduler stays off until a super administrator enables it under Settings → Scheduled jobs."
  />

  <div class="admin-stack">
    <div v-if="banner" class="admin-banner is-success" role="status">
      <span>{{ banner }}</span>
      <button class="btn-link" type="button" @click="banner = ''">Dismiss</button>
    </div>

    <section class="metric-grid is-four" aria-label="Integration totals">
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

    <div v-if="batchesQuery.isError.value || rowsQuery.isError.value" class="admin-state is-error" role="alert">
      <p>
        {{ (batchesQuery.error.value ?? rowsQuery.error.value)?.message ?? 'Could not load the integrations.' }}
      </p>
      <div>
        <button
          class="btn btn-secondary btn-sm"
          type="button"
          @click="
            batchesQuery.refetch();
            rowsQuery.refetch();
          "
        >
          Try again
        </button>
      </div>
    </div>

    <template v-else>
      <AdminPanel
        title="Batches"
        subtitle="Received files; select one to filter the rows."
        icon="plug"
        tone="teal"
        flush
      >
        <template #badge>
          <span class="admin-chip">{{ batchesQuery.isPending.value ? 'Loading…' : formatQuantity(batchTotal) }}</span>
        </template>

        <div class="admin-table-wrap" :class="{ 'is-busy': batchesQuery.isFetching.value }">
          <table class="admin-table integration-batches">
            <colgroup>
              <col style="width: 10%" />
              <col style="width: 24%" />
              <col style="width: 14%" />
              <col style="width: 8%" />
              <col style="width: 10%" />
              <col style="width: 34%" />
            </colgroup>
            <thead>
              <tr>
                <th scope="col">Source</th>
                <th scope="col">File</th>
                <th scope="col">Received</th>
                <th scope="col">Rows</th>
                <th scope="col">Status</th>
                <th scope="col">Error</th>
              </tr>
            </thead>
            <tbody v-if="batchesQuery.isPending.value">
              <tr v-for="index in 3" :key="index" aria-hidden="true">
                <td colspan="6"><span class="admin-skeleton" style="width: 65%"></span></td>
              </tr>
            </tbody>
            <tbody v-else-if="batches.length === 0">
              <tr>
                <td colspan="6" class="admin-empty">No integration batches have been received.</td>
              </tr>
            </tbody>
            <tbody v-else>
              <tr
                v-for="batch in batches"
                :key="batch.id"
                tabindex="0"
                :class="{ 'is-selected': selectedBatch === batch.id }"
                @click="selectBatch(batch.id)"
                @keydown.enter="selectBatch(batch.id)"
              >
                <td data-label="Source">
                  <span class="cell-strong">{{ batch.source }}</span>
                </td>
                <td data-label="File">{{ batch.file_name }}</td>
                <td data-label="Received">{{ formatTimestamp(batch.received_at) }}</td>
                <td data-label="Rows">{{ formatQuantity(batch.row_count) }}</td>
                <td data-label="Status">
                  <span class="row-status" :class="batchStatusTone(batch.status)">{{ batch.status }}</span>
                </td>
                <td data-label="Error" class="integration-error">{{ batch.error ?? '—' }}</td>
              </tr>
            </tbody>
          </table>
        </div>

        <template #footer>
          <div class="admin-footer">
            <span>{{ formatQuantity(batchTotal) }} batches</span>
            <div class="admin-pager">
              <button class="btn btn-secondary btn-xs" type="button" :disabled="batchPage <= 1" @click="batchPage = 1">
                « First
              </button>
              <button class="btn btn-secondary btn-xs" type="button" :disabled="batchPage <= 1" @click="batchPage -= 1">
                Previous
              </button>
              <span class="page-label">Page {{ batchPage }} of {{ batchPages }}</span>
              <button
                class="btn btn-secondary btn-xs"
                type="button"
                :disabled="batchPage >= batchPages"
                @click="batchPage += 1"
              >
                Next
              </button>
              <button
                class="btn btn-secondary btn-xs"
                type="button"
                :disabled="batchPage >= batchPages"
                @click="batchPage = batchPages"
              >
                Last »
              </button>
            </div>
          </div>
        </template>
      </AdminPanel>

      <AdminPanel
        title="Rows"
        :subtitle="`Review queue — ${batchLabel}. Click a row for the redacted payload.`"
        icon="clipboard"
        tone="blue"
        flush
      >
        <template #badge>
          <span class="admin-chip">{{ rowsQuery.isPending.value ? 'Loading…' : formatQuantity(total) + ' rows' }}</span>
        </template>

        <div class="admin-toolbar is-inset">
          <label class="admin-search-wrap">
            <svg class="admin-search-icon" viewBox="0 0 24 24" aria-hidden="true">
              <circle cx="11" cy="11" r="6" />
              <path d="m16 16 5 5" />
            </svg>
            <span class="visually-hidden">Search external case or claim number</span>
            <input
              v-model.lazy="search"
              class="input admin-search"
              type="search"
              placeholder="External case or claim no"
              autocomplete="off"
            />
          </label>
          <select v-model="status" class="input admin-select" aria-label="Filter by row status">
            <option value="all">All statuses</option>
            <option value="PENDING">Pending</option>
            <option value="APPROVED">Approved</option>
            <option value="REJECTED">Rejected</option>
            <option value="ERROR">Error</option>
          </select>
          <select
            class="input admin-select"
            :value="selectedBatch ?? ''"
            aria-label="Filter by batch"
            @change="onBatchSelect"
          >
            <option value="">All batches</option>
            <option v-for="batch in batches" :key="batch.id" :value="batch.id">{{ batch.file_name }}</option>
          </select>
          <button
            v-if="selectedBatch !== null || search || status !== 'all'"
            class="btn btn-secondary btn-sm"
            type="button"
            @click="
              selectedBatch = null;
              search = '';
              status = 'all';
            "
          >
            Clear filters
          </button>
        </div>

        <div class="admin-table-wrap" :class="{ 'is-busy': isBusy }">
          <table class="admin-table integration-rows">
            <colgroup>
              <col style="width: 22%" />
              <col style="width: 16%" />
              <col style="width: 10%" />
              <col style="width: 26%" />
              <col style="width: 26%" />
            </colgroup>
            <thead>
              <tr>
                <th scope="col">External case</th>
                <th scope="col">Claim no</th>
                <th scope="col">Status</th>
                <th scope="col">Casefile</th>
                <th scope="col">Review</th>
              </tr>
            </thead>
            <tbody v-if="rowsQuery.isPending.value">
              <tr v-for="index in 6" :key="index" aria-hidden="true">
                <td colspan="5"><span class="admin-skeleton" style="width: 70%"></span></td>
              </tr>
            </tbody>
            <tbody v-else-if="rows.length === 0">
              <tr>
                <td colspan="5" class="admin-empty">No integration rows match these filters.</td>
              </tr>
            </tbody>
            <tbody v-else>
              <tr
                v-for="row in rows"
                :key="row.id"
                tabindex="0"
                @click="openDetail(row)"
                @keydown.enter="openDetail(row)"
              >
                <td data-label="External case">
                  <div class="cell-strong mono">{{ row.external_case_id }}</div>
                  <div class="cell-sub">{{ row.batch_source }} · {{ row.batch_file_name }}</div>
                </td>
                <td data-label="Claim no">
                  <span class="mono">{{ row.claim_no }}</span>
                </td>
                <td data-label="Status">
                  <span class="row-status" :class="rowStatusTone(row.status)">{{ row.status }}</span>
                </td>
                <td data-label="Casefile">
                  <RouterLink
                    v-if="row.casefile_id !== null && row.casefile_reference && canOpenCasefile"
                    class="integration-link"
                    :to="{ name: 'casefile', params: { id: row.casefile_id } }"
                    @click.stop
                    @keydown.stop
                  >
                    {{ row.casefile_reference }}
                  </RouterLink>
                  <span v-else>{{ row.casefile_reference ?? 'Not linked' }}</span>
                </td>
                <td data-label="Review">
                  <div v-if="row.reviewer_name" class="cell-strong">{{ row.reviewer_name }}</div>
                  <div v-if="row.processed_at" class="cell-sub">{{ formatTimestamp(row.processed_at) }}</div>
                  <div v-if="row.review_comment" class="cell-sub integration-comment">{{ row.review_comment }}</div>
                  <span v-if="!row.reviewer_name && !row.processed_at">—</span>
                </td>
              </tr>
            </tbody>
          </table>
        </div>

        <template #footer>
          <div class="admin-footer">
            <span
              >{{ formatQuantity(showingFrom) }}–{{ formatQuantity(showingTo) }} of {{ formatQuantity(total) }}</span
            >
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
    v-if="detail || detailLoading || detailError"
    :title="detail ? `Claim ${detail.claim_no}` : 'Integration row'"
    :subtitle="detail ? `${detail.external_case_id} · ${detail.batch_file_name}` : 'Loading the row'"
    tone="info"
    wide
    @close="closeDetail"
  >
    <div v-if="detailLoading" class="admin-state">
      <span class="admin-skeleton" style="width: 60%"></span>
      <span class="admin-skeleton" style="width: 90%; margin-top: 10px"></span>
    </div>
    <div v-else-if="detailError" class="admin-state is-error" role="alert">{{ detailError }}</div>

    <template v-else-if="detail">
      <section class="admin-form-section tone-blue">
        <header class="admin-form-section-head">
          <h3>Row</h3>
          <span class="row-status" :class="rowStatusTone(detail.status)">{{ detail.status }}</span>
        </header>
        <div class="admin-form-section-body">
          <dl class="admin-kv">
            <dt>Batch</dt>
            <dd>{{ detail.batch_source }} · {{ detail.batch_file_name }}</dd>
            <dt>Received</dt>
            <dd>{{ formatTimestamp(detail.batch_received_at) }}</dd>
            <dt>External case</dt>
            <dd class="mono">{{ detail.external_case_id }}</dd>
            <dt>Claim number</dt>
            <dd class="mono">{{ detail.claim_no }}</dd>
            <dt>Casefile</dt>
            <dd>
              <RouterLink
                v-if="detail.casefile_id !== null && detail.casefile_reference && canOpenCasefile"
                class="integration-link"
                :to="{ name: 'casefile', params: { id: detail.casefile_id } }"
              >
                {{ detail.casefile_reference }}
              </RouterLink>
              <span v-else>{{ detail.casefile_reference ?? 'Not linked' }}</span>
            </dd>
            <dt>Reviewed by</dt>
            <dd>
              {{ detail.reviewer_name ?? '—' }}
              <template v-if="detail.processed_at"> · {{ formatTimestamp(detail.processed_at) }}</template>
            </dd>
            <dt>Review note</dt>
            <dd>{{ detail.review_comment ?? '—' }}</dd>
            <dt v-if="detail.error">Error</dt>
            <dd v-if="detail.error" class="integration-error">{{ detail.error }}</dd>
          </dl>
        </div>
      </section>

      <section class="admin-form-section tone-teal">
        <header class="admin-form-section-head">
          <h3>Payload</h3>
          <span class="form-note">Insured ID numbers redacted</span>
        </header>
        <div class="admin-form-section-body">
          <pre class="integration-payload">{{ JSON.stringify(detail.payload, null, 2) }}</pre>
        </div>
      </section>
    </template>

    <template #footer>
      <button class="btn btn-secondary" type="button" @click="closeDetail">Close</button>
      <template v-if="detail && detail.status === 'PENDING' && canApprove">
        <button class="btn btn-danger" type="button" @click="openAction('reject')">Reject</button>
        <button class="btn btn-primary" type="button" @click="openAction('approve')">Approve</button>
      </template>
    </template>
  </AppDialog>

  <AppDialog
    v-if="actionOpen && detail"
    :title="action === 'approve' ? 'Approve integration row' : 'Reject integration row'"
    :subtitle="`${detail.external_case_id} · ${detail.claim_no}`"
    :tone="action === 'approve' ? 'info' : 'danger'"
    @close="closeAction"
  >
    <p v-if="action === 'approve'">
      Approve this row? It will be marked approved and linked to a casefile when exactly one claim-number match exists.
    </p>
    <p v-else>Reject this row and keep the reason with it for support. A reason is required.</p>

    <label class="field">
      <span class="field-label">{{ action === 'approve' ? 'Comment (optional)' : 'Reason' }}</span>
      <textarea
        v-model="comment"
        class="input integration-comment-input"
        :maxlength="500"
        :placeholder="action === 'approve' ? 'Optional note' : 'Why is this row rejected?'"
      ></textarea>
    </label>

    <p v-if="actionError" class="form-error" role="alert">{{ actionError }}</p>

    <template #footer>
      <button class="btn btn-secondary" type="button" :disabled="actionBusy" @click="closeAction">Cancel</button>
      <button
        class="btn"
        :class="action === 'approve' ? 'btn-primary' : 'btn-danger'"
        type="button"
        :disabled="actionBusy"
        @click="confirmAction"
      >
        {{ actionBusy ? 'Saving…' : action === 'approve' ? 'Approve row' : 'Reject row' }}
      </button>
    </template>
  </AppDialog>
</template>

<style scoped>
.integration-batches tr {
  cursor: pointer;
}

.integration-batches tr.is-selected td {
  background: var(--color-info-wash);
}

.integration-batches thead th,
.integration-rows thead th {
  padding: 9px 12px;
}

.integration-error {
  max-width: 260px;
  overflow-wrap: anywhere;
}

.integration-comment {
  max-width: 240px;
  overflow-wrap: anywhere;
}

.row-status {
  display: inline-flex;
  align-items: center;
  height: 19px;
  padding: 0 7px;
  border-radius: var(--radius-pill);
  font-size: 10px;
  font-weight: var(--weight-medium);
  letter-spacing: 0.3px;
  text-transform: uppercase;
}

.row-status.is-pending {
  background: var(--color-warning-wash);
  color: var(--color-warning-strong);
}

.row-status.is-approved {
  background: var(--color-success-wash);
  color: var(--color-success);
}

.row-status.is-rejected {
  background: var(--color-danger-wash);
  color: var(--color-danger);
}

.row-status.is-error {
  background: var(--color-chip-gray);
  color: var(--color-graphite);
}

.integration-link {
  color: var(--color-primary);
  text-decoration: none;
}

.integration-link:hover {
  text-decoration: underline;
}

.integration-payload {
  max-height: 320px;
  overflow: auto;
  padding: var(--space-10) var(--space-12);
  border: 1px solid var(--color-hairline);
  border-radius: var(--radius-inner);
  margin: 0;
  background: var(--color-mist-panel);
  font-family: var(--font-mono);
  font-size: 11px;
  line-height: 1.5;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}

.integration-comment-input {
  height: auto;
  min-height: 90px;
  padding: 10px var(--space-12);
  resize: vertical;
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

@media (max-width: 820px) {
  .integration-batches thead,
  .integration-rows thead {
    display: none;
  }

  .integration-batches,
  .integration-rows {
    min-width: 0;
  }

  .integration-batches td:first-child,
  .integration-rows td:first-child {
    display: block;
  }
}
</style>
