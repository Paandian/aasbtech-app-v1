<script setup lang="ts">
import { useQuery } from '@tanstack/vue-query';
import { computed, ref, watch } from 'vue';
import { RouterLink, useRouter } from 'vue-router';

import { ApiError } from '../api/client';
import { createClaim, listClaimAdjusters, listClaims, type ClaimFilters } from '../api/claims';
import { listBranches } from '../api/reference';
import AppDialog from '../components/AppDialog.vue';
import AppShell from '../components/AppShell.vue';
import ClaimStatusPill from '../components/ClaimStatusPill.vue';
import { claimMonthLabel, currentClaimMonth } from '../lib/claims';
import { formatAmount, formatQuantity, formatTimestamp } from '../lib/format';
import { useAuthStore } from '../stores/auth';
import { useToastStore } from '../stores/toast';

import type { ClaimGroupStatus } from '@aasb/contracts';

const auth = useAuthStore();
const router = useRouter();
const toast = useToastStore();

const canReadAll = computed(() => auth.hasPermission('claim.read.all'));

const showCreate = ref(false);
const creating = ref(false);
const createError = ref<string | null>(null);
const newMonth = ref(currentClaimMonth());
const newAdjuster = ref<number | ''>('');

const month = ref('');
const view = ref<'active' | 'current' | 'pending'>('active');
const status = ref<ClaimGroupStatus | ''>('');
const adjusterId = ref<number | ''>('');
const branchId = ref<number | ''>('');
const searchInput = ref('');
const search = ref('');
const page = ref(1);
const pageSize = ref(20);

let debounce: ReturnType<typeof setTimeout> | undefined;
watch(searchInput, (value) => {
  clearTimeout(debounce);
  debounce = setTimeout(() => {
    search.value = value.trim();
    page.value = 1;
  }, 250);
});

watch([month, view, status, adjusterId, branchId], () => {
  page.value = 1;
});

watch(branchId, () => {
  adjusterId.value = '';
});

watch(pageSize, () => {
  page.value = 1;
});

const filters = computed<ClaimFilters>(() => {
  const value: ClaimFilters = { view: view.value, page: page.value, page_size: pageSize.value };
  if (month.value) value.month = month.value;
  if (status.value) value.status = status.value;
  if (adjusterId.value !== '') value.adjuster_id = Number(adjusterId.value);
  if (branchId.value !== '') value.branch_id = Number(branchId.value);
  if (search.value) value.search = search.value;
  return value;
});

const claimsQuery = useQuery({
  queryKey: computed(() => ['claims', filters.value]),
  queryFn: () => listClaims(filters.value),
});
const { data: claimsData, isPending, isError, isFetching, error: claimsError, refetch } = claimsQuery;

const adjustersQuery = useQuery({
  queryKey: computed(() => ['claims', 'adjusters', branchId.value]),
  queryFn: () => listClaimAdjusters(branchId.value === '' ? undefined : Number(branchId.value)),
  enabled: canReadAll,
});
const allAdjustersQuery = useQuery({
  queryKey: ['claims', 'adjusters', 'all'],
  queryFn: () => listClaimAdjusters(),
  enabled: canReadAll,
});

const branchesQuery = useQuery({
  queryKey: ['claims', 'branches'],
  queryFn: listBranches,
  enabled: canReadAll,
});

const claims = computed(() => claimsData.value?.data ?? []);
const counts = computed(() => claimsData.value?.counts);
const canCreate = computed(
  () => auth.hasPermission('claim.admin.override') && (counts.value?.allow_manual_group ?? false),
);
const total = computed(() => claimsData.value?.meta.total ?? 0);
const totalPages = computed(() => Math.max(1, Math.ceil(total.value / pageSize.value)));
const showingFrom = computed(() => (total.value === 0 ? 0 : (page.value - 1) * pageSize.value + 1));
const showingTo = computed(() => Math.min(page.value * pageSize.value, total.value));

function goToPage(target: number): void {
  page.value = Math.min(Math.max(1, target), totalPages.value);
}

const errorMessage = computed(() => {
  const error = claimsError.value;
  if (error instanceof ApiError) return error.message;
  return error instanceof Error ? error.message : 'Could not load monthly claims.';
});

function openClaim(id: number): void {
  void router.push({ name: 'claim', params: { id: String(id) } });
}

function belowMinimum(sectionA: string): boolean {
  return Number(sectionA) < Number(counts.value?.minimum_amount ?? '20000');
}

const hasFilters = computed(
  () =>
    searchInput.value.trim() !== '' ||
    month.value !== '' ||
    status.value !== '' ||
    adjusterId.value !== '' ||
    branchId.value !== '',
);

function clearFilters(): void {
  searchInput.value = '';
  search.value = '';
  month.value = '';
  status.value = '';
  adjusterId.value = '';
  branchId.value = '';
  page.value = 1;
}

async function submitCreate(): Promise<void> {
  if (canReadAll.value && newAdjuster.value === '') {
    createError.value = 'Choose the adjuster whose group is missing.';
    return;
  }
  creating.value = true;
  createError.value = null;
  try {
    const created = await createClaim({
      month: newMonth.value,
      ...(newAdjuster.value === '' ? {} : { adjuster_id: Number(newAdjuster.value) }),
    });
    showCreate.value = false;
    toast.push(`Claim group created for ${claimMonthLabel(created.month)}.`, 'success');
    await router.push({ name: 'claim', params: { id: String(created.id) } });
  } catch (caught) {
    createError.value =
      caught instanceof ApiError || caught instanceof Error ? caught.message : 'Could not create the claim group.';
  } finally {
    creating.value = false;
  }
}

const STATUS_OPTIONS: ReadonlyArray<{ value: ClaimGroupStatus; label: string }> = [
  { value: 'DRAFT', label: 'Draft' },
  { value: 'MANAGER_REVIEW', label: 'Manager review' },
  { value: 'MANAGER_APPROVED', label: 'Manager approved' },
  { value: 'PAYROLL_CLERK_REVIEW', label: 'Payroll clerk review' },
  { value: 'PAYROLL_CLERK_APPROVED', label: 'Payroll clerk approved' },
  { value: 'PAYROLL_MANAGER_REVIEW', label: 'Payroll manager review' },
  { value: 'QUERIED', label: 'Queried' },
  { value: 'REJECTED', label: 'Rejected' },
  { value: 'PENDING', label: 'Pending' },
  { value: 'PAID', label: 'Paid' },
];
</script>

<template>
  <AppShell>
    <nav class="breadcrumb" aria-label="Breadcrumb">
      <RouterLink :to="{ name: 'casefiles' }">Casefiles</RouterLink>
      <span class="sep">/</span><span>Monthly claims</span>
    </nav>

    <header class="list-head">
      <div>
        <div class="eyebrow">
          <span class="dot" aria-hidden="true" />
          {{ canReadAll ? 'Claims office' : 'My claims' }}
          <span class="reference">{{ formatQuantity(total) }} groups</span>
        </div>
        <h1>Monthly claims</h1>
        <p class="lede">
          One group per adjuster per invoice month: Section A from invoiced casefiles, Sections B and C for the rest,
          then manager and payroll approval.
        </p>
      </div>
      <div class="head-actions">
        <RouterLink class="btn btn-secondary" :to="{ name: 'claims-bookkeeping' }">Bookkeeping</RouterLink>
        <button v-if="canCreate" class="btn btn-primary" type="button" @click="showCreate = true">
          Create missing group
        </button>
      </div>
    </header>

    <nav class="view-tabs" aria-label="Claim lists">
      <button type="button" class="view-tab" :class="{ 'is-active': view === 'active' }" @click="view = 'active'">
        Active claims
        <span class="tab-count">{{ formatQuantity(counts?.active ?? 0) }}</span>
      </button>
      <button type="button" class="view-tab" :class="{ 'is-active': view === 'current' }" @click="view = 'current'">
        Current month
        <span class="tab-count">{{ formatQuantity(counts?.current ?? 0) }}</span>
      </button>
      <button type="button" class="view-tab" :class="{ 'is-active': view === 'pending' }" @click="view = 'pending'">
        Pending
        <span class="tab-count">{{ formatQuantity(counts?.pending ?? 0) }}</span>
      </button>
    </nav>

    <section class="stats" aria-label="Claim summary">
      <div class="stat">
        <span class="stat-value">{{ formatQuantity(counts?.total ?? 0) }}</span>
        <span class="stat-label">All groups</span>
      </div>
      <div class="stat">
        <span class="stat-value">{{ formatQuantity(counts?.draft ?? 0) }}</span>
        <span class="stat-label">Drafts</span>
      </div>
      <div class="stat">
        <span class="stat-value">{{ formatQuantity(counts?.pending_manager ?? 0) }}</span>
        <span class="stat-label">Manager review</span>
      </div>
      <div class="stat">
        <span class="stat-value">{{ formatQuantity(counts?.pending_payroll_clerk ?? 0) }}</span>
        <span class="stat-label">Payroll clerk</span>
      </div>
      <div class="stat">
        <span class="stat-value">{{ formatQuantity(counts?.pending_payroll_manager ?? 0) }}</span>
        <span class="stat-label">Payroll manager</span>
      </div>
      <div class="stat">
        <span class="stat-value">{{ formatQuantity(counts?.queried ?? 0) }}</span>
        <span class="stat-label">Queried</span>
      </div>
      <div class="stat">
        <span class="stat-value">{{ formatQuantity(counts?.paid ?? 0) }}</span>
        <span class="stat-label">Paid</span>
      </div>
    </section>

    <p class="minimum-note">
      Minimum claim: <strong>{{ formatAmount(counts?.minimum_amount ?? '20000.00') }}</strong> of Section A. This is a
      warning; payroll makes the final decision.
    </p>
    <p class="scope-note">
      Status cards count every invoice month. The Active, Current and Pending tabs are month-scoped; their counts sit
      beside the tab names.
    </p>

    <section class="toolbar" aria-label="Claim filters">
      <label class="search-field">
        <span class="visually-hidden">Search claim groups</span>
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <circle cx="11" cy="11" r="6" />
          <path d="m16 16 4 4" />
        </svg>
        <input v-model="searchInput" type="search" placeholder="Month, adjuster or branch" />
      </label>

      <label class="filter-field">
        <span>Month</span>
        <input v-model="month" type="month" />
      </label>

      <label class="filter-field">
        <span>Status</span>
        <select v-model="status">
          <option value="">All statuses</option>
          <option v-for="option in STATUS_OPTIONS" :key="option.value" :value="option.value">
            {{ option.label }}
          </option>
        </select>
      </label>

      <label v-if="canReadAll" class="filter-field">
        <span>Branch</span>
        <select v-model="branchId">
          <option value="">All branches</option>
          <option v-for="branch in branchesQuery.data.value ?? []" :key="branch.id" :value="branch.id">
            {{ branch.name }}
          </option>
        </select>
      </label>

      <label v-if="canReadAll" class="filter-field">
        <span>Adjuster</span>
        <select v-model="adjusterId">
          <option value="">All adjusters</option>
          <option v-for="person in adjustersQuery.data.value ?? []" :key="person.id" :value="person.id">
            {{ person.name }}
          </option>
        </select>
      </label>

      <button v-if="hasFilters" class="clear-filters" type="button" @click="clearFilters">Clear filters</button>
    </section>

    <div class="table-card">
      <div v-if="isError" class="state state-error" role="alert">
        <p>{{ errorMessage }}</p>
        <button class="btn btn-secondary btn-sm" type="button" @click="refetch()">Try again</button>
      </div>
      <p v-else-if="isPending" class="state">Loading monthly claims…</p>
      <div v-else-if="claims.length === 0" class="state">
        No claim groups match these filters.
        <span v-if="canCreate">Create one for the current month to begin.</span>
      </div>
      <div v-else class="table-wrap" :class="{ 'is-busy': isFetching }">
        <table>
          <caption class="visually-hidden">
            Monthly claim groups, newest month first.
          </caption>
          <thead>
            <tr>
              <th scope="col">Month</th>
              <th scope="col">Adjuster</th>
              <th scope="col">Branch</th>
              <th scope="col">Status</th>
              <th scope="col" class="num">Lines</th>
              <th scope="col" class="num">Section A</th>
              <th scope="col" class="num">Total</th>
              <th scope="col" class="num">Paid</th>
              <th scope="col">Updated</th>
              <th scope="col"><span class="visually-hidden">Open</span></th>
            </tr>
          </thead>
          <tbody>
            <tr
              v-for="group in claims"
              :key="group.id"
              tabindex="0"
              @click="openClaim(group.id)"
              @keydown.enter="openClaim(group.id)"
            >
              <td class="month">{{ claimMonthLabel(group.month) }}</td>
              <td>{{ group.adjuster_name }}</td>
              <td>{{ group.branch_name ?? '—' }}</td>
              <td><ClaimStatusPill :status="group.status" /></td>
              <td class="num">{{ formatQuantity(group.line_count) }}</td>
              <td class="num money">
                {{ formatAmount(group.section_a_total) }}
                <span
                  v-if="belowMinimum(group.section_a_total)"
                  class="below-tag"
                  title="Below the minimum claim amount"
                  >below</span
                >
              </td>
              <td class="num money">{{ formatAmount(group.total_amount) }}</td>
              <td class="num money">{{ group.paid_amount ? formatAmount(group.paid_amount) : '—' }}</td>
              <td class="quiet">{{ formatTimestamp(group.updated_at) }}</td>
              <td class="arrow" aria-hidden="true">→</td>
            </tr>
          </tbody>
        </table>
      </div>

      <footer v-if="!isError && total > 0" class="table-foot">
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
          <button class="btn btn-secondary btn-sm" type="button" :disabled="page <= 1" @click="goToPage(1)">
            First
          </button>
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
    </div>

    <AppDialog
      v-if="showCreate"
      title="Create missing group"
      subtitle="Admin-only repair. Normal claim groups are created automatically."
      @close="showCreate = false"
    >
      <div class="form-grid">
        <label class="field">
          <span>Invoice month</span>
          <input v-model="newMonth" class="input" type="month" />
        </label>
        <label v-if="canReadAll" class="field">
          <span>Adjuster</span>
          <select v-model="newAdjuster" class="input">
            <option value="">Choose an adjuster</option>
            <option v-for="person in allAdjustersQuery.data.value ?? []" :key="person.id" :value="person.id">
              {{ person.name }}
            </option>
          </select>
        </label>
        <p v-else class="note">This group will be created for you.</p>
        <p class="note">
          Use this only when the automatic forecast missed a group. The usual Current month and day-1 jobs create the
          group automatically.
        </p>
        <p v-if="createError" class="error" role="alert">{{ createError }}</p>
      </div>
      <template #footer>
        <button class="btn btn-secondary" type="button" :disabled="creating" @click="showCreate = false">Cancel</button>
        <button class="btn btn-primary" type="button" :disabled="creating || !newMonth" @click="submitCreate">
          {{ creating ? 'Creating…' : 'Create missing group' }}
        </button>
      </template>
    </AppDialog>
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
  margin-bottom: var(--space-24);
}

.eyebrow {
  display: flex;
  align-items: center;
  gap: 7px;
  margin-bottom: 8px;
  color: var(--color-graphite);
  font-size: 11px;
  font-weight: var(--weight-medium);
  letter-spacing: 0.04em;
  text-transform: uppercase;
}

.dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--color-primary);
}

.reference {
  color: var(--color-fog-gray);
  letter-spacing: 0;
  text-transform: none;
}

h1 {
  margin: 0;
  color: var(--color-ink);
  font-size: 32px;
  font-weight: var(--weight-w550);
  letter-spacing: -0.03em;
}

.lede {
  max-width: 680px;
  margin: 8px 0 0;
  color: var(--color-graphite);
  font-size: var(--text-body);
  line-height: 1.55;
}

.head-actions {
  display: flex;
  gap: 8px;
  flex: none;
}

.view-tabs {
  display: inline-flex;
  gap: 4px;
  margin-bottom: var(--space-16);
  padding: 4px;
  border: 1px solid var(--color-hairline);
  border-radius: var(--radius-button);
  background: var(--color-mist-panel);
}

.view-tab {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  height: 30px;
  padding: 0 12px;
  border: 0;
  border-radius: var(--radius-nav);
  background: transparent;
  color: var(--color-graphite);
  font: inherit;
  font-size: var(--text-date);
  font-weight: var(--weight-medium);
  cursor: pointer;
}

.view-tab:hover {
  background: var(--color-paper);
}

.view-tab.is-active {
  background: var(--color-paper);
  color: var(--color-primary);
  box-shadow: var(--shadow-hairline-lift);
}

.tab-count {
  min-width: 18px;
  padding: 1px 5px;
  border-radius: var(--radius-pill);
  background: var(--color-chip-gray);
  color: var(--color-graphite);
  font-size: 10px;
  font-variant-numeric: tabular-nums;
  text-align: center;
}

.view-tab.is-active .tab-count {
  background: var(--color-info-wash);
  color: var(--color-primary);
}

.minimum-note {
  margin: -6px 0 var(--space-16);
  color: var(--color-ash-gray);
  font-size: var(--text-date);
}

.minimum-note strong {
  color: var(--color-graphite);
}

.scope-note {
  margin: -8px 0 var(--space-16);
  color: var(--color-fog-gray);
  font-size: 10px;
}

.below-tag {
  display: inline-block;
  margin-left: 5px;
  padding: 1px 5px;
  border-radius: var(--radius-pill);
  background: var(--color-warning-wash);
  color: var(--color-warning-strong);
  font-family: inherit;
  font-size: 9px;
  font-weight: var(--weight-medium);
  letter-spacing: 0.02em;
  text-transform: uppercase;
  vertical-align: middle;
}

.stats {
  display: grid;
  grid-template-columns: repeat(7, minmax(0, 1fr));
  gap: 10px;
  margin-bottom: var(--space-16);
}

.stat {
  display: grid;
  gap: 2px;
  padding: 14px 16px;
  border: 1px solid var(--color-hairline);
  border-radius: var(--radius-card);
  background: var(--color-paper);
}

.stat-value {
  color: var(--color-ink);
  font-size: 24px;
  font-weight: var(--weight-w550);
  font-variant-numeric: tabular-nums;
  letter-spacing: -0.02em;
}

.stat-label {
  color: var(--color-ash-gray);
  font-size: 11px;
}

.toolbar {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-end;
  gap: 10px;
  margin-bottom: var(--space-16);
  padding: 12px;
  border: 1px solid var(--color-hairline);
  border-radius: var(--radius-card);
  background: var(--color-mist-panel);
}

.search-field {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 250px;
  height: 34px;
  flex: 1;
  padding: 0 10px;
  border: 1px solid var(--color-hairline);
  border-radius: var(--radius-button);
  background: var(--color-paper);
}

.search-field svg {
  width: 16px;
  height: 16px;
  flex: none;
  fill: none;
  stroke: var(--color-fog-gray);
  stroke-width: 1.7;
}

.search-field input {
  width: 100%;
  border: 0;
  outline: 0;
  background: transparent;
  color: var(--color-ink);
  font: inherit;
}

.filter-field {
  display: grid;
  gap: 3px;
  color: var(--color-ash-gray);
  font-size: 10px;
  font-weight: var(--weight-medium);
  letter-spacing: 0.04em;
  text-transform: uppercase;
}

.filter-field input,
.filter-field select {
  height: 34px;
  padding: 0 8px;
  border: 1px solid var(--color-hairline);
  border-radius: var(--radius-button);
  background: var(--color-paper);
  color: var(--color-ink);
  font: inherit;
  font-size: var(--text-date);
  text-transform: none;
}

.clear-filters {
  height: 34px;
  margin-left: auto;
  padding: 0 10px;
  align-self: flex-end;
  border: 1px solid transparent;
  border-radius: var(--radius-button);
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

.table-card {
  overflow: hidden;
  border: 1px solid var(--color-hairline);
  border-radius: var(--radius-card);
  background: var(--color-paper);
}

.table-wrap {
  overflow-x: auto;
}

.table-wrap.is-busy {
  opacity: 0.6;
}

table {
  width: 100%;
  border-collapse: collapse;
  font-size: var(--text-body);
}

th {
  padding: 10px 14px;
  border-bottom: 1px solid var(--color-hairline);
  background: var(--color-mist-panel);
  color: var(--color-ash-gray);
  font-size: 10px;
  font-weight: var(--weight-medium);
  letter-spacing: 0.05em;
  text-align: left;
  text-transform: uppercase;
  white-space: nowrap;
}

td {
  padding: 12px 14px;
  border-bottom: 1px solid var(--color-hairline);
  color: var(--color-ink);
  vertical-align: middle;
}

tbody tr {
  cursor: pointer;
  transition: background 120ms var(--ease-out);
}

tbody tr:hover,
tbody tr:focus-visible {
  outline: 0;
  background: var(--color-info-wash);
}

tbody tr:last-child td {
  border-bottom: 0;
}

.month {
  font-weight: var(--weight-w500);
}

.num {
  text-align: right;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

.money {
  font-family: var(--font-mono);
  font-size: var(--text-date);
}

.quiet {
  color: var(--color-ash-gray);
  font-size: var(--text-date);
  white-space: nowrap;
}

.arrow {
  color: var(--color-fog-gray);
  text-align: right;
}

.table-foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-12);
  padding: 12px 16px;
  border-top: 1px solid var(--color-hairline);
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

.state {
  padding: 28px 20px;
  color: var(--color-graphite);
  text-align: center;
}

.state-error {
  color: var(--color-danger-strong);
}

.form-grid {
  display: grid;
  gap: 14px;
}

.field {
  display: grid;
  gap: 6px;
  color: var(--color-graphite);
  font-size: var(--text-date);
  font-weight: var(--weight-medium);
}

.note {
  margin: 0;
  color: var(--color-ash-gray);
  font-size: var(--text-date);
  line-height: 1.5;
}

.error {
  margin: 0;
  color: var(--color-danger-strong);
  font-size: var(--text-date);
}

@media (max-width: 1100px) {
  .stats {
    grid-template-columns: repeat(4, minmax(0, 1fr));
  }
}

@media (max-width: 720px) {
  .list-head {
    align-items: flex-start;
    flex-direction: column;
  }

  .stats {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }

  .toolbar {
    align-items: stretch;
    flex-direction: column;
  }

  .search-field {
    min-width: 0;
  }

  .table-foot {
    align-items: flex-start;
    flex-direction: column;
  }

  .foot-left {
    flex-wrap: wrap;
  }

  .pager {
    flex-wrap: wrap;
  }
}
</style>
