<script setup lang="ts">
import { LEGACY_STAGES } from '@aasb/contracts';
import { useQuery, useQueryClient } from '@tanstack/vue-query';
import { computed, ref, watch } from 'vue';
import { RouterLink } from 'vue-router';

import { bulkAcceptCasefiles, listMyTasks, type CasefileFilters } from '../api/casefiles';
import { getMasterReference } from '../api/reference';
import AppShell from '../components/AppShell.vue';
import StagePill from '../components/StagePill.vue';
import { formatBusinessDate, formatQuantity, stageLabel } from '../lib/format';
import { useToastStore } from '../stores/toast';

import type { CasefileSummary, LegacyStageCode } from '@aasb/contracts';

const toast = useToastStore();
const queryClient = useQueryClient();

const ACCEPT_STAGES = new Set<string>(['ADAC', 'EDAC', 'CLERK']);

const searchInput = ref('');
const search = ref('');
const stage = ref<LegacyStageCode | ''>('');
const insurerId = ref<number | ''>('');
const branchId = ref<number | ''>('');
const departmentId = ref<number | ''>('');
const page = ref(1);
const pageSize = ref(20);

const referenceQuery = useQuery({ queryKey: ['reference', 'master'], queryFn: getMasterReference });
const branches = computed(() => referenceQuery.data.value?.branches ?? []);
const departments = computed(() => referenceQuery.data.value?.departments ?? []);
const insurers = computed(() => referenceQuery.data.value?.insurers ?? []);

const filters = computed<CasefileFilters>(() => ({
  ...(search.value ? { q: search.value } : {}),
  ...(stage.value ? { stage: stage.value } : {}),
  ...(insurerId.value === '' ? {} : { insurer_id: Number(insurerId.value) }),
  ...(branchId.value === '' ? {} : { branch_id: Number(branchId.value) }),
  ...(departmentId.value === '' ? {} : { department_id: Number(departmentId.value) }),
  page: page.value,
  page_size: pageSize.value,
  sort: '-days',
}));

const tasksQuery = useQuery({
  queryKey: computed(() => ['casefiles', 'my-tasks', filters.value]),
  queryFn: () => listMyTasks(filters.value),
});

const rows = computed(() => tasksQuery.data.value?.data ?? []);
const total = computed(() => tasksQuery.data.value?.meta.total ?? 0);
const totalPages = computed(() => Math.max(1, Math.ceil(total.value / pageSize.value)));
const showingFrom = computed(() => (total.value === 0 ? 0 : (page.value - 1) * pageSize.value + 1));
const showingTo = computed(() => Math.min(page.value * pageSize.value, total.value));

const selected = ref<Set<number>>(new Set());
const accepting = ref(false);
const bulkMessage = ref('');
const bulkError = ref('');

const selectableRows = computed(() => rows.value.filter((row) => ACCEPT_STAGES.has(row.legacy_stage ?? '')));
const allSelected = computed(
  () => selectableRows.value.length > 0 && selectableRows.value.every((row) => selected.value.has(row.id)),
);

watch([search, stage, insurerId, branchId, departmentId], () => {
  page.value = 1;
  selected.value = new Set();
});
watch(pageSize, () => {
  page.value = 1;
});
watch(rows, (list) => {
  const ids = new Set(list.map((row) => row.id));
  selected.value = new Set([...selected.value].filter((id) => ids.has(id)));
});

function applySearch(): void {
  search.value = searchInput.value.trim();
  page.value = 1;
}

function clearFilters(): void {
  searchInput.value = '';
  search.value = '';
  stage.value = '';
  insurerId.value = '';
  branchId.value = '';
  departmentId.value = '';
  page.value = 1;
  selected.value = new Set();
}

const hasFilters = computed(
  () =>
    search.value !== '' ||
    stage.value !== '' ||
    insurerId.value !== '' ||
    branchId.value !== '' ||
    departmentId.value !== '',
);

function toggleRow(row: CasefileSummary): void {
  if (!ACCEPT_STAGES.has(row.legacy_stage ?? '')) return;
  const next = new Set(selected.value);
  if (next.has(row.id)) next.delete(row.id);
  else next.add(row.id);
  selected.value = next;
}

function toggleAll(): void {
  selected.value = allSelected.value ? new Set() : new Set(selectableRows.value.map((row) => row.id));
}

async function accept(ids: number[]): Promise<void> {
  if (ids.length === 0 || accepting.value) return;
  accepting.value = true;
  bulkMessage.value = '';
  bulkError.value = '';
  try {
    const versions = Object.fromEntries(
      rows.value.filter((row) => ids.includes(row.id)).map((row) => [String(row.id), row.row_version]),
    );
    const result = await bulkAcceptCasefiles({
      ids,
      ...(Object.keys(versions).length > 0 ? { expected_versions: versions } : {}),
    });
    const failed = result.results.filter((entry) => !entry.ok);
    const succeeded = result.results.length - failed.length;

    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['casefiles', 'my-tasks'] }),
      queryClient.invalidateQueries({ queryKey: ['casefiles', 'stats'] }),
      queryClient.invalidateQueries({ queryKey: ['casefiles', 'welcome'] }),
    ]);

    selected.value = new Set(failed.map((entry) => entry.id));
    if (failed.length === 0) {
      bulkMessage.value = `${String(succeeded)} file${succeeded === 1 ? '' : 's'} accepted.`;
      toast.push(bulkMessage.value, 'success');
    } else {
      bulkError.value = `${String(succeeded)} accepted; ${String(failed.length)} still need attention: ${failed
        .map((entry) => `#${String(entry.id)} ${entry.error ?? 'could not accept'}`)
        .join('; ')}`;
      toast.push('Some files could not be accepted.', 'error');
    }
  } catch (error) {
    bulkError.value = error instanceof Error ? error.message : 'Could not accept the selected files.';
  } finally {
    accepting.value = false;
  }
}

function acceptSelected(): void {
  void accept([...selected.value]);
}

function goToPage(target: number): void {
  page.value = Math.min(Math.max(1, target), totalPages.value);
}
</script>

<template>
  <AppShell>
    <nav class="breadcrumb" aria-label="Breadcrumb"><span>My Tasks</span></nav>

    <header class="list-head">
      <div>
        <h1>My Tasks</h1>
        <p class="lede">Every active file where you are the current adjuster, editor or clerk.</p>
      </div>
      <div class="head-actions">
        <RouterLink class="btn btn-secondary btn-sm" :to="{ name: 'casefiles' }">Casefiles</RouterLink>
        <RouterLink class="btn btn-secondary btn-sm" :to="{ name: 'welcome' }">Welcome</RouterLink>
      </div>
    </header>

    <section class="filters" aria-label="My Tasks filters">
      <form class="field search-field" @submit.prevent="applySearch">
        <span>Search</span>
        <div class="search-row">
          <input v-model="searchInput" type="search" placeholder="Reference, insured or vehicle" />
          <button class="btn btn-secondary btn-sm" type="submit">Apply</button>
        </div>
      </form>
      <label class="field">
        <span>Stage</span>
        <select v-model="stage">
          <option value="">All active stages</option>
          <option v-for="code in LEGACY_STAGES" :key="code" :value="code">{{ stageLabel(code) }}</option>
        </select>
      </label>
      <label class="field">
        <span>Insurer</span>
        <select v-model="insurerId">
          <option value="">All insurers</option>
          <option v-for="insurer in insurers" :key="insurer.id" :value="insurer.id">{{ insurer.name }}</option>
        </select>
      </label>
      <label class="field">
        <span>Branch</span>
        <select v-model="branchId">
          <option value="">All branches</option>
          <option v-for="branch in branches" :key="branch.id" :value="branch.id">
            {{ branch.code }} - {{ branch.name }}
          </option>
        </select>
      </label>
      <label class="field">
        <span>Department</span>
        <select v-model="departmentId">
          <option value="">All departments</option>
          <option v-for="department in departments" :key="department.id" :value="department.id">
            {{ department.name }}
          </option>
        </select>
      </label>
      <button v-if="hasFilters" class="clear-filters" type="button" @click="clearFilters">Clear filters</button>
    </section>

    <section class="bulk-bar" aria-label="Bulk acceptance">
      <label class="select-all">
        <input
          type="checkbox"
          :checked="allSelected"
          :disabled="selectableRows.length === 0 || accepting"
          @change="toggleAll"
        />
        <span>Select all to accept</span>
      </label>
      <span class="selected-count">{{ selected.size }} selected</span>
      <button
        class="btn btn-primary btn-sm"
        type="button"
        :disabled="selected.size === 0 || accepting"
        @click="acceptSelected"
      >
        {{ accepting ? 'Accepting.' : 'Accept selected' }}
      </button>
    </section>

    <p v-if="bulkMessage" class="form-success" role="status">{{ bulkMessage }}</p>
    <p v-if="bulkError" class="form-error" role="alert">{{ bulkError }}</p>

    <div class="table-card">
      <div v-if="tasksQuery.isPending.value" class="state">Loading your tasks.</div>
      <div v-else-if="tasksQuery.isError.value" class="state state-error" role="alert">
        <p>
          {{ tasksQuery.error.value instanceof Error ? tasksQuery.error.value.message : 'Could not load My Tasks.' }}
        </p>
        <button class="btn btn-secondary btn-sm" type="button" @click="tasksQuery.refetch()">Try again</button>
      </div>
      <div v-else-if="rows.length === 0" class="state">No active assignments.</div>
      <table v-else class="task-table">
        <thead>
          <tr>
            <th class="col-check"><span class="visually-hidden">Select</span></th>
            <th>File</th>
            <th>Insurer / branch</th>
            <th>Stage</th>
            <th>DOA / days</th>
            <th>TAT</th>
            <th class="col-action">Action</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="row in rows" :key="row.id" :class="{ 'is-overdue': row.tat_state === 'overdue' }">
            <td class="col-check">
              <input
                type="checkbox"
                :checked="selected.has(row.id)"
                :disabled="!ACCEPT_STAGES.has(row.legacy_stage ?? '') || accepting"
                :aria-label="`Select ${row.reference}`"
                @change="toggleRow(row)"
              />
            </td>
            <td>
              <RouterLink class="ref-link mono" :to="{ name: 'casefile', params: { id: row.id } }">{{
                row.reference
              }}</RouterLink>
              <div class="cell-name">{{ row.insured_name ?? 'Unnamed file' }}</div>
              <div v-if="row.vehicle_no" class="cell-sub mono">{{ row.vehicle_no.toUpperCase() }}</div>
            </td>
            <td>
              <div class="cell-name">{{ row.insurer_name ?? '-' }}</div>
              <div class="cell-sub">{{ row.branch_name ?? '-' }}</div>
            </td>
            <td><StagePill :code="row.legacy_stage" short /></td>
            <td>
              <div>{{ formatBusinessDate(row.received_at) }}</div>
              <span class="tat-age" :class="`is-${row.tat_state}`">{{ row.days_open }} days</span>
            </td>
            <td>
              <span class="tat-label" :class="`is-${row.tat_state}`">{{ row.tat_state }}</span>
              <div v-if="row.tat_max_days !== null" class="cell-sub">max {{ row.tat_max_days }} days</div>
            </td>
            <td class="col-action">
              <button
                v-if="ACCEPT_STAGES.has(row.legacy_stage ?? '')"
                class="btn btn-secondary btn-xs"
                type="button"
                :disabled="accepting"
                @click="accept([row.id])"
              >
                Accept
              </button>
              <span v-else class="cell-sub">In progress</span>
            </td>
          </tr>
        </tbody>
      </table>
    </div>

    <footer v-if="total > 0" class="table-foot">
      <div class="foot-left">
        <span class="foot-count">{{ showingFrom }}-{{ showingTo }} of {{ formatQuantity(total) }}</span>
        <label class="size-label">
          <span>Rows</span>
          <select v-model.number="pageSize" class="input-size">
            <option :value="20">20</option>
            <option :value="50">50</option>
            <option :value="100">100</option>
          </select>
        </label>
      </div>
      <div class="pager" aria-label="Pagination">
        <button class="btn btn-secondary btn-sm" type="button" :disabled="page <= 1" @click="goToPage(1)">First</button>
        <button class="btn btn-secondary btn-sm" type="button" :disabled="page <= 1" @click="goToPage(page - 1)">
          Previous
        </button>
        <span class="page-label">Page {{ page }} of {{ totalPages }}</span>
        <button
          class="btn btn-secondary btn-sm"
          type="button"
          :disabled="page >= totalPages"
          @click="goToPage(page + 1)"
        >
          Next
        </button>
        <button
          class="btn btn-secondary btn-sm"
          type="button"
          :disabled="page >= totalPages"
          @click="goToPage(totalPages)"
        >
          Last
        </button>
      </div>
    </footer>
  </AppShell>
</template>

<style scoped>
.breadcrumb {
  margin-bottom: var(--space-12);
  color: var(--color-ash-gray);
  font-size: var(--text-date);
}

.list-head {
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  gap: var(--space-16);
  margin-bottom: var(--space-16);
}

h1 {
  margin: 0;
  color: var(--color-ink);
  font-size: var(--text-heading);
  font-weight: var(--weight-w450);
  letter-spacing: -0.6px;
}

.lede {
  margin: 5px 0 0;
  color: var(--color-graphite);
  font-size: var(--text-ui);
}

.head-actions {
  display: flex;
  gap: 8px;
}

.filters {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-end;
  gap: 10px;
  margin-bottom: var(--space-12);
}

.field {
  display: grid;
  gap: 5px;
  min-width: 145px;
  color: var(--color-ash-gray);
  font-size: var(--text-nav);
}

.field input,
.field select {
  height: 32px;
  padding: 0 9px;
  border: 1px solid var(--color-hairline);
  border-radius: var(--radius-inner);
  background: var(--color-paper);
  color: var(--color-ink);
  font: inherit;
  font-size: var(--text-date);
}

.search-field {
  min-width: 280px;
}

.search-row {
  display: flex;
  gap: 6px;
}

.clear-filters {
  height: 32px;
  margin-left: auto;
  padding: 0 10px;
  align-self: flex-end;
  border: 1px solid transparent;
  border-radius: var(--radius-inner);
  background: transparent;
  color: var(--color-ash-gray);
  font: inherit;
  font-size: 11px;
  font-weight: var(--weight-medium);
  cursor: pointer;
}

.clear-filters:hover {
  border-color: var(--color-hairline);
  background: var(--color-paper);
  color: var(--color-danger-strong);
}

.bulk-bar {
  display: flex;
  align-items: center;
  gap: 14px;
  min-height: 42px;
  margin-bottom: var(--space-12);
  padding: 6px 12px;
  border: 1px solid var(--color-hairline);
  border-radius: var(--radius-inner);
  background: var(--color-mist-panel);
}

.select-all {
  display: flex;
  align-items: center;
  gap: 7px;
  color: var(--color-graphite);
  font-size: var(--text-date);
}

.selected-count {
  color: var(--color-ash-gray);
  font-size: var(--text-date);
}

.bulk-bar .btn {
  margin-left: auto;
}

.table-card {
  overflow: hidden;
  border: 1px solid var(--color-hairline);
  border-radius: var(--radius-card);
  background: var(--color-paper);
  box-shadow: var(--shadow-hairline-lift);
}

.task-table {
  width: 100%;
  border-collapse: collapse;
  font-size: var(--text-date);
}

.task-table th {
  padding: 9px 12px;
  border-bottom: 1px solid var(--color-hairline);
  background: var(--color-paper);
  color: var(--color-ash-gray);
  font-size: var(--text-label);
  font-weight: var(--weight-medium);
  text-align: left;
  text-transform: uppercase;
}

.task-table td {
  padding: 10px 12px;
  border-bottom: 1px solid var(--color-hairline);
  vertical-align: middle;
}

.task-table tbody tr:hover {
  background: var(--color-info-wash);
}

.task-table tbody tr.is-overdue td:first-child {
  box-shadow: inset 5px 0 0 var(--color-danger);
}

.col-check {
  width: 36px;
  text-align: center;
}

.col-action {
  width: 90px;
  text-align: right;
}

.cell-name {
  max-width: 260px;
  overflow: hidden;
  color: var(--color-ink);
  font-weight: var(--weight-medium);
  text-overflow: ellipsis;
  white-space: nowrap;
}

.cell-sub {
  margin-top: 2px;
  color: var(--color-ash-gray);
  font-size: 11px;
}

.ref-link {
  color: var(--color-primary);
  text-decoration: none;
}

.ref-link:hover {
  text-decoration: underline;
}

.tat-age,
.tat-label {
  display: inline-flex;
  margin-top: 3px;
  padding: 1px 6px;
  border-radius: var(--radius-pill);
  font-size: 10px;
  font-weight: var(--weight-medium);
  text-transform: capitalize;
}

.tat-age.is-alert,
.tat-label.is-alert {
  background: var(--color-warning-wash);
  color: var(--color-warning-strong);
}

.tat-age.is-overdue,
.tat-label.is-overdue {
  background: var(--color-danger-wash);
  color: var(--color-danger-strong);
}

.tat-age.is-ok,
.tat-label.is-ok {
  background: var(--color-success-wash);
  color: var(--color-success);
}

.tat-age.is-none,
.tat-label.is-none {
  background: var(--color-chip-gray);
  color: var(--color-ash-gray);
}

.state {
  padding: 28px 20px;
  color: var(--color-graphite);
  text-align: center;
}

.state-error {
  color: var(--color-danger-strong);
}

.form-error,
.form-success {
  margin: 0 0 var(--space-12);
  font-size: var(--text-date);
}

.form-error {
  color: var(--color-danger);
}

.form-success {
  color: var(--color-success);
}

.table-foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-12);
  padding: 12px 16px;
  color: var(--color-ash-gray);
  font-size: var(--text-date);
}

.foot-left,
.pager {
  display: flex;
  align-items: center;
  gap: 10px;
}

.foot-count {
  font-variant-numeric: tabular-nums;
}

.size-label {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 10px;
  text-transform: uppercase;
}

.input-size {
  height: 26px;
  padding: 0 5px;
  border: 1px solid var(--color-hairline);
  border-radius: var(--radius-nav);
  background: var(--color-paper);
  color: var(--color-ink);
  font: inherit;
  font-size: var(--text-date);
}

.page-label {
  min-width: 90px;
  text-align: center;
}

.visually-hidden {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip: rect(0 0 0 0);
  white-space: nowrap;
}

@media (max-width: 850px) {
  .list-head {
    align-items: flex-start;
    flex-direction: column;
  }

  .table-card {
    overflow-x: auto;
  }

  .task-table {
    min-width: 760px;
  }

  .table-foot {
    align-items: flex-start;
    flex-direction: column;
  }

  .pager {
    flex-wrap: wrap;
  }
}
</style>
