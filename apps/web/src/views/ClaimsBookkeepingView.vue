<script setup lang="ts">
import { useQuery } from '@tanstack/vue-query';
import { computed, ref, watch } from 'vue';
import { RouterLink } from 'vue-router';

import { downloadBookkeepingExport, listBookkeeping, listClaimAdjusters, type BookkeepingFilters } from '../api/claims';
import { listBranches } from '../api/reference';
import AppShell from '../components/AppShell.vue';
import ClaimStatusPill from '../components/ClaimStatusPill.vue';
import { claimMonthLabel } from '../lib/claims';
import { formatAmount, formatTimestamp } from '../lib/format';
import { useAuthStore } from '../stores/auth';
import { useToastStore } from '../stores/toast';

const auth = useAuthStore();
const toast = useToastStore();
const canReadAll = computed(() => auth.hasPermission('claim.read.all'));

const view = ref<'all' | 'paid' | 'outstanding'>('all');
const monthFrom = ref('');
const monthTo = ref('');
const adjusterId = ref<number | ''>('');
const branchId = ref<number | ''>('');
const searchInput = ref('');
const search = ref('');
const exporting = ref<'csv' | 'pdf' | null>(null);
const page = ref(1);
const pageSize = ref(20);

const filters = computed<BookkeepingFilters>(() => ({
  view: view.value,
  page: page.value,
  page_size: pageSize.value,
  ...(monthFrom.value ? { month_from: monthFrom.value } : {}),
  ...(monthTo.value ? { month_to: monthTo.value } : {}),
  ...(adjusterId.value === '' ? {} : { adjuster_id: Number(adjusterId.value) }),
  ...(branchId.value === '' ? {} : { branch_id: Number(branchId.value) }),
  ...(search.value ? { search: search.value } : {}),
}));

watch([view, monthFrom, monthTo, adjusterId, branchId, search], () => {
  page.value = 1;
});
watch(branchId, () => {
  adjusterId.value = '';
});
watch(pageSize, () => {
  page.value = 1;
});

const registerQuery = useQuery({
  queryKey: computed(() => ['claims', 'bookkeeping', filters.value]),
  queryFn: () => listBookkeeping(filters.value),
});
const { data, isPending, isError, error } = registerQuery;

const adjustersQuery = useQuery({
  queryKey: computed(() => ['claims', 'adjusters', branchId.value]),
  queryFn: () => listClaimAdjusters(branchId.value === '' ? undefined : Number(branchId.value)),
  enabled: canReadAll,
});
const branchesQuery = useQuery({
  queryKey: ['claims', 'branches'],
  queryFn: listBranches,
  enabled: canReadAll,
});

const totals = computed(() => data.value?.totals);
const rows = computed(() => data.value?.data ?? []);
const total = computed(() => data.value?.meta.total ?? 0);
const totalPages = computed(() => Math.max(1, Math.ceil(total.value / pageSize.value)));
const showingFrom = computed(() => (total.value === 0 ? 0 : (page.value - 1) * pageSize.value + 1));
const showingTo = computed(() => Math.min(page.value * pageSize.value, total.value));
const errorMessage = computed(() =>
  error.value instanceof Error ? error.value.message : 'Could not load the bookkeeping register.',
);

function goToPage(target: number): void {
  page.value = Math.min(Math.max(1, target), totalPages.value);
}

function applySearch(): void {
  search.value = searchInput.value.trim();
}

const hasFilters = computed(
  () =>
    monthFrom.value !== '' ||
    monthTo.value !== '' ||
    adjusterId.value !== '' ||
    branchId.value !== '' ||
    searchInput.value.trim() !== '',
);

function clearFilters(): void {
  monthFrom.value = '';
  monthTo.value = '';
  adjusterId.value = '';
  branchId.value = '';
  searchInput.value = '';
  search.value = '';
  page.value = 1;
}

async function exportRegister(format: 'csv' | 'pdf'): Promise<void> {
  exporting.value = format;
  try {
    await downloadBookkeepingExport(format, filters.value);
  } catch (caught) {
    const message = caught instanceof Error ? caught.message : `Could not export the ${format.toUpperCase()} register.`;
    toast.push(message, 'error');
  } finally {
    exporting.value = null;
  }
}
</script>

<template>
  <AppShell>
    <nav class="breadcrumb" aria-label="Breadcrumb">
      <RouterLink :to="{ name: 'claims' }">Monthly claims</RouterLink>
      <span class="sep">/</span><span>Bookkeeping</span>
    </nav>

    <header class="list-head">
      <div>
        <div class="eyebrow">
          <span class="dot" aria-hidden="true" />
          {{ canReadAll ? 'Claims office' : 'My claims' }}
          <span class="reference">{{ total }} rows</span>
        </div>
        <h1>Claims bookkeeping</h1>
        <p class="lede">
          Paid and outstanding claim groups with receipts and payment proof. Read-only register; no GL or bank
          reconciliation.
        </p>
      </div>
      <div class="head-actions">
        <button class="btn btn-secondary" type="button" :disabled="exporting !== null" @click="exportRegister('csv')">
          {{ exporting === 'csv' ? 'Exporting…' : 'Export CSV' }}
        </button>
        <button class="btn btn-primary" type="button" :disabled="exporting !== null" @click="exportRegister('pdf')">
          {{ exporting === 'pdf' ? 'Preparing…' : 'Export PDF' }}
        </button>
      </div>
    </header>

    <section class="view-tabs" aria-label="Bookkeeping view">
      <button type="button" class="view-tab" :class="{ 'is-active': view === 'all' }" @click="view = 'all'">All</button>
      <button type="button" class="view-tab" :class="{ 'is-active': view === 'paid' }" @click="view = 'paid'">
        Paid
      </button>
      <button
        type="button"
        class="view-tab"
        :class="{ 'is-active': view === 'outstanding' }"
        @click="view = 'outstanding'"
      >
        Outstanding
      </button>
    </section>

    <section class="filters" aria-label="Bookkeeping filters">
      <label class="field">
        <span>From month</span>
        <input v-model="monthFrom" type="month" />
      </label>
      <label class="field">
        <span>To month</span>
        <input v-model="monthTo" type="month" />
      </label>
      <label v-if="canReadAll" class="field">
        <span>Branch</span>
        <select v-model="branchId">
          <option value="">All branches</option>
          <option v-for="branch in branchesQuery.data.value ?? []" :key="branch.id" :value="branch.id">
            {{ branch.name }}
          </option>
        </select>
      </label>
      <label v-if="canReadAll" class="field">
        <span>Adjuster</span>
        <select v-model="adjusterId">
          <option value="">All adjusters</option>
          <option v-for="person in adjustersQuery.data.value ?? []" :key="person.id" :value="person.id">
            {{ person.name }}
          </option>
        </select>
      </label>
      <form class="field search-field" @submit.prevent="applySearch">
        <span>Search</span>
        <div class="search-row">
          <input v-model="searchInput" type="search" placeholder="Adjuster, branch or receipt no." />
          <button class="btn btn-secondary btn-sm" type="submit">Apply</button>
        </div>
      </form>
      <button v-if="hasFilters" class="clear-filters" type="button" @click="clearFilters">Clear filters</button>
    </section>

    <section class="stats" aria-label="Bookkeeping totals">
      <div class="stat">
        <span class="stat-value">{{ formatAmount(totals?.claim_total ?? '0.00') }}</span>
        <span class="stat-label">Claim total</span>
      </div>
      <div class="stat">
        <span class="stat-value">{{ formatAmount(totals?.paid_total ?? '0.00') }}</span>
        <span class="stat-label">Paid</span>
      </div>
      <div class="stat">
        <span class="stat-value">{{ formatAmount(totals?.outstanding_total ?? '0.00') }}</span>
        <span class="stat-label">Outstanding</span>
      </div>
    </section>

    <div v-if="isPending" class="state">Loading the bookkeeping register…</div>
    <div v-else-if="isError" class="state state-error" role="alert">{{ errorMessage }}</div>
    <div v-else class="table-card">
      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th scope="col">Invoice month</th>
              <th scope="col">Adjuster</th>
              <th scope="col">Branch</th>
              <th scope="col">Status</th>
              <th scope="col" class="num">Claim total</th>
              <th scope="col" class="num">Amount payable</th>
              <th scope="col" class="num">Paid</th>
              <th scope="col">Receipt no.</th>
              <th scope="col">Paid date</th>
              <th scope="col">Proof</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="row in rows" :key="row.id">
              <td>
                <RouterLink :to="{ name: 'claim', params: { id: row.id } }">{{
                  claimMonthLabel(row.month)
                }}</RouterLink>
              </td>
              <td>{{ row.adjuster_name }}</td>
              <td>{{ row.branch_name ?? '—' }}</td>
              <td><ClaimStatusPill :status="row.status" /></td>
              <td class="num money">{{ formatAmount(row.claim_total) }}</td>
              <td class="num money">{{ formatAmount(row.amount_payable) }}</td>
              <td class="num money">{{ formatAmount(row.paid_amount) }}</td>
              <td class="mono">{{ row.receipt_no ?? '—' }}</td>
              <td>{{ row.paid_at ? formatTimestamp(row.paid_at) : '—' }}</td>
              <td>{{ row.payment_proof ? 'Yes' : 'No' }}</td>
            </tr>
          </tbody>
        </table>
        <p v-if="rows.length === 0" class="empty">No rows match the filter.</p>
      </div>

      <footer class="table-foot">
        <div class="foot-left">
          <span class="foot-count">{{ showingFrom }}-{{ showingTo }} of {{ total }}</span>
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
          <button class="btn btn-secondary btn-xs" type="button" :disabled="page <= 1" @click="goToPage(1)">
            First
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
            Last
          </button>
        </div>
      </footer>
    </div>
  </AppShell>
</template>

<style scoped>
.breadcrumb {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 14px;
  color: var(--color-ash-gray);
  font-size: var(--text-nav);
}

.breadcrumb a {
  color: var(--color-graphite);
  text-decoration: none;
}

.sep {
  color: var(--color-fog-gray);
}

.list-head {
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  gap: var(--space-24);
  margin-bottom: var(--space-16);
}

.eyebrow {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-bottom: 8px;
  color: var(--color-ash-gray);
  font-size: var(--text-nav);
}

.dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: var(--color-accent);
}

.reference {
  font-family: var(--font-mono);
}

h1 {
  margin: 0 0 6px;
  font-size: 26px;
  font-weight: var(--weight-semibold);
  letter-spacing: -0.03em;
}

.lede {
  max-width: 760px;
  margin: 0;
  color: var(--color-graphite);
  font-size: var(--text-body);
  line-height: 1.5;
}

.head-actions {
  display: flex;
  gap: 8px;
}

.view-tabs {
  display: flex;
  gap: 4px;
  margin-bottom: var(--space-16);
  border-bottom: 1px solid var(--color-hairline);
}

.view-tab {
  padding: 8px 12px;
  border: 0;
  border-bottom: 2px solid transparent;
  background: none;
  color: var(--color-ash-gray);
  font: inherit;
  font-size: var(--text-nav);
  cursor: pointer;
}

.view-tab.is-active {
  border-bottom-color: var(--color-accent);
  color: var(--color-ink);
  font-weight: var(--weight-medium);
}

.filters {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-end;
  gap: 12px;
  margin-bottom: var(--space-16);
}

.field {
  display: grid;
  gap: 5px;
  min-width: 150px;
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

.search-row input {
  flex: 1;
}

.stats {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 12px;
  margin-bottom: var(--space-16);
}

.stat {
  display: grid;
  gap: 4px;
  padding: 14px 16px;
  border: 1px solid var(--color-hairline);
  border-radius: var(--radius-inner);
  background: var(--color-paper);
}

.stat-value {
  color: var(--color-ink);
  font-family: var(--font-mono);
  font-size: 18px;
  font-weight: var(--weight-medium);
}

.stat-label {
  color: var(--color-ash-gray);
  font-size: var(--text-nav);
}

.table-card {
  display: grid;
  gap: 0;
}

.table-wrap {
  overflow-x: auto;
  border: 1px solid var(--color-hairline);
  border-radius: var(--radius-inner);
  background: var(--color-paper);
}

.table-foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-12);
  padding: 10px 2px;
  color: var(--color-ash-gray);
  font-size: var(--text-date);
}

.foot-left {
  display: flex;
  align-items: center;
  gap: 14px;
}

.foot-count {
  font-variant-numeric: tabular-nums;
}

.size-label {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  color: var(--color-ash-gray);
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

.pager {
  display: flex;
  align-items: center;
  gap: 6px;
}

.page-label {
  min-width: 92px;
  color: var(--color-graphite);
  font-size: var(--text-date);
  text-align: center;
}

@media (max-width: 760px) {
  .table-foot {
    align-items: flex-start;
    flex-direction: column;
  }

  .foot-left {
    flex-wrap: wrap;
  }
}

table {
  width: 100%;
  border-collapse: collapse;
  font-size: 11px;
}

th,
td {
  padding: 9px 8px;
  border-bottom: 1px solid var(--color-hairline);
  text-align: left;
  white-space: nowrap;
}

th {
  background: var(--color-mist-panel);
  color: var(--color-ash-gray);
  font-size: 9px;
  font-weight: var(--weight-medium);
  letter-spacing: 0.04em;
  text-transform: uppercase;
}

tbody tr:last-child td {
  border-bottom: 0;
}

.num {
  text-align: right;
}

.money,
.mono {
  font-family: var(--font-mono);
  font-variant-numeric: tabular-nums;
}

td a {
  color: var(--color-ink);
  text-decoration: underline;
}

.empty,
.state {
  padding: 18px;
  color: var(--color-ash-gray);
  font-size: var(--text-date);
  text-align: center;
}

.state-error {
  color: var(--color-danger-strong);
}
</style>
