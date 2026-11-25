<script setup lang="ts">
import { LEGACY_STAGES, type LegacyStageCode } from '@aasb/contracts';
import { keepPreviousData, useQuery } from '@tanstack/vue-query';
import { computed, ref, watch } from 'vue';
import { RouterLink, useRouter } from 'vue-router';

import { listCasefiles, type CasefileFilters } from '../api/casefiles';
import { ApiError } from '../api/client';
import AppShell from '../components/AppShell.vue';
import {
  formatBusinessDate,
  formatQuantity,
  formatTimestamp,
  stageLabel,
  stageShortLabel,
  stageTone,
} from '../lib/format';
import { useAuthStore } from '../stores/auth';

const auth = useAuthStore();
const router = useRouter();

const searchInput = ref('');
const search = ref('');
const stages = ref<LegacyStageCode[]>([]);
const pageSize = ref(25);
const page = ref(1);

let debounce: ReturnType<typeof setTimeout> | undefined;
watch(searchInput, (value) => {
  clearTimeout(debounce);
  debounce = setTimeout(() => {
    search.value = value.trim();
    page.value = 1;
  }, 250);
});

watch(stages, () => {
  page.value = 1;
});

/** The Archive toggle is a shortcut for the two archived stages; the stage menu remains the precise control. */
const archiveOnly = computed({
  get: () => stages.value.length === 2 && stages.value.includes('CLO') && stages.value.includes('CANC'),
  set: (on: boolean) => {
    stages.value = on ? ['CLO', 'CANC'] : [];
  },
});

/** Filter names use the client's vocabulary: the 18 V3 stages, not the internal phases. */
const stageFilterLabel = computed(() => {
  if (stages.value.length === 0) return 'All stages';
  if (stages.value.length === 1) {
    const code = stages.value[0];
    return code ? stageLabel(code) : 'All stages';
  }
  return `${String(stages.value.length)} stages`;
});

/** Opening the popover should show the selection, even when the checked item is far down the list. */
const menu = ref<HTMLDetailsElement | null>(null);
function revealChecked(): void {
  const element = menu.value;
  if (!element?.open) return;
  requestAnimationFrame(() => {
    element.querySelector<HTMLInputElement>('.menu-item input:checked')?.scrollIntoView({ block: 'nearest' });
  });
}

const filters = computed<CasefileFilters>(() => {
  const value: CasefileFilters = { page: page.value, page_size: pageSize.value };
  if (search.value) value.q = search.value;
  if (stages.value.length > 0) value.stage = [...stages.value];
  return value;
});

const { data, isPending, isError, error, refetch, isFetching } = useQuery({
  queryKey: computed(() => ['casefiles', filters.value]),
  queryFn: () => listCasefiles(filters.value),
  placeholderData: keepPreviousData,
});

const rows = computed(() => data.value?.data ?? []);
const total = computed(() => data.value?.meta.total ?? 0);
const totalPages = computed(() => Math.max(1, Math.ceil(total.value / pageSize.value)));
const showingFrom = computed(() => (total.value === 0 ? 0 : (page.value - 1) * pageSize.value + 1));
const showingTo = computed(() => Math.min(page.value * pageSize.value, total.value));
const hasPrevious = computed(() => page.value > 1);
const hasNext = computed(() => page.value < totalPages.value);

watch(pageSize, () => {
  page.value = 1;
});

function goToPage(target: number): void {
  page.value = Math.min(Math.max(1, target), totalPages.value);
}

const errorMessage = computed(() => {
  const value = error.value;
  if (value instanceof ApiError && value.code === 'FORBIDDEN') {
    return 'Your role does not have access to casefiles.';
  }
  return value instanceof Error ? value.message : 'Could not load casefiles.';
});

function open(id: number): void {
  void router.push({ name: 'casefile', params: { id } });
}

const canCreate = computed(() => auth.hasPermission('casefile.create'));
</script>

<template>
  <AppShell>
    <div class="page-head">
      <div>
        <p class="eyebrow mono">Casefiles</p>
        <h1>Working queue</h1>
        <p class="lede">
          {{ formatQuantity(total) }}
          {{ stages.length > 0 ? 'files for the selected stages' : 'active files' }} in your scope. Closed and cancelled
          files appear when you choose those stages.
        </p>
      </div>
      <button
        class="btn btn-secondary"
        type="button"
        disabled
        :title="canCreate ? 'Casefile creation arrives with the lifecycle slice' : 'Your role cannot create casefiles'"
      >
        New casefile
      </button>
    </div>

    <div class="queue">
      <section class="window" aria-labelledby="queue-title">
        <header class="window-head">
          <h2 id="queue-title">All casefiles</h2>
          <div class="filters">
            <label class="search">
              <span class="visually-hidden">Search claim no, vehicle or insured</span>
              <input
                v-model="searchInput"
                class="input input-search"
                type="search"
                placeholder="Claim no, vehicle, insured, ref…"
                autocomplete="off"
              />
            </label>

            <label class="select">
              <span class="visually-hidden">Stage</span>
              <details ref="menu" class="menu" @toggle="revealChecked">
                <summary class="input menu-summary">
                  {{ stageFilterLabel }}
                  <button
                    v-if="stages.length > 0"
                    class="menu-clear-x"
                    type="button"
                    title="Clear stages"
                    aria-label="Clear stages"
                    @click.prevent.stop="stages = []"
                  >
                    ×
                  </button>
                  <span class="caret" aria-hidden="true">▾</span>
                </summary>
                <div class="menu-panel">
                  <label v-for="code in LEGACY_STAGES" :key="code" class="menu-item">
                    <input v-model="stages" type="checkbox" :value="code" />
                    <span>{{ stageLabel(code) }}</span>
                  </label>
                </div>
              </details>
            </label>

            <label class="toggle">
              <input v-model="archiveOnly" type="checkbox" />
              <span>Archive</span>
            </label>
          </div>
        </header>

        <div v-if="isError" class="state state-error" role="alert">
          <p>{{ errorMessage }}</p>
          <button class="btn btn-secondary btn-sm" type="button" @click="refetch()">Try again</button>
        </div>

        <div v-else class="table-wrap" :class="{ 'is-busy': isFetching }">
          <table class="table">
            <thead>
              <tr>
                <th scope="col" class="col-num">#</th>
                <th scope="col">Ref</th>
                <th scope="col">Insured</th>
                <th scope="col">Insurer / branch</th>
                <th scope="col">Stage</th>
                <th scope="col">Adjuster</th>
                <th scope="col">Received</th>
                <th scope="col">Updated</th>
              </tr>
            </thead>

            <tbody v-if="isPending">
              <tr v-for="row in 8" :key="row" class="skeleton">
                <td><span class="bar w-40"></span></td>
                <td><span class="bar w-40"></span></td>
                <td><span class="bar w-80"></span></td>
                <td><span class="bar w-70"></span></td>
                <td><span class="bar w-50"></span></td>
                <td><span class="bar w-60"></span></td>
                <td><span class="bar w-50"></span></td>
                <td><span class="bar w-50"></span></td>
              </tr>
            </tbody>

            <tbody v-else-if="rows.length === 0">
              <tr>
                <td colspan="8" class="empty">
                  No casefiles match these filters.
                  <button
                    v-if="search || stages.length > 0"
                    class="btn-link"
                    type="button"
                    @click="
                      searchInput = '';
                      search = '';
                      stages = [];
                    "
                  >
                    Clear filters
                  </button>
                </td>
              </tr>
            </tbody>

            <tbody v-else>
              <tr v-for="(row, index) in rows" :key="row.id" class="row" @click="open(row.id)">
                <td class="col-num quiet mono">{{ (page - 1) * pageSize + index + 1 }}</td>
                <td class="cell-ref">
                  <RouterLink class="ref-link mono" :to="{ name: 'casefile', params: { id: row.id } }" @click.stop>
                    {{ row.reference }}
                  </RouterLink>
                  <span v-if="row.is_flagged" class="flag" title="Flagged">●</span>
                </td>
                <td>
                  <span class="primary truncate" :title="row.insured_name ?? ''">{{ row.insured_name ?? '—' }}</span>
                  <span v-if="row.vehicle_no" class="secondary mono truncate" :title="row.vehicle_no.toUpperCase()">
                    {{ row.vehicle_no.toUpperCase() }}
                  </span>
                </td>
                <td>
                  <span class="primary truncate" :title="row.insurer_name ?? ''">{{ row.insurer_name ?? '—' }}</span>
                  <span class="secondary truncate" :title="row.branch_name ?? ''">{{ row.branch_name ?? '—' }}</span>
                </td>
                <td>
                  <span
                    class="stage"
                    :class="`is-${stageTone(row.legacy_stage)}`"
                    :title="stageLabel(row.legacy_stage)"
                  >
                    {{ stageShortLabel(row.legacy_stage) }}
                  </span>
                </td>
                <td>
                  <span class="truncate" :title="row.adjuster_name ?? ''">{{ row.adjuster_name ?? '—' }}</span>
                </td>
                <td class="nowrap">{{ formatBusinessDate(row.received_at) }}</td>
                <td class="nowrap quiet">{{ formatTimestamp(row.updated_at) }}</td>
              </tr>
            </tbody>
          </table>
        </div>

        <footer class="window-foot">
          <div class="foot-left">
            <span class="quiet mono">
              {{ formatQuantity(showingFrom) }}–{{ formatQuantity(showingTo) }} of {{ formatQuantity(total) }}
            </span>
            <label class="page-size">
              <span class="visually-hidden">Rows per page</span>
              <select v-model.number="pageSize" class="input input-size">
                <option :value="25">25</option>
                <option :value="50">50</option>
                <option :value="100">100</option>
              </select>
              <span class="quiet">per page</span>
            </label>
          </div>
          <div class="pager">
            <button class="btn btn-secondary btn-sm" type="button" :disabled="!hasPrevious" @click="goToPage(1)">
              « First
            </button>
            <button class="btn btn-secondary btn-sm" type="button" :disabled="!hasPrevious" @click="goToPage(page - 1)">
              Previous
            </button>
            <span class="quiet page-label mono">Page {{ page }} of {{ totalPages }}</span>
            <button class="btn btn-secondary btn-sm" type="button" :disabled="!hasNext" @click="goToPage(page + 1)">
              Next
            </button>
            <button class="btn btn-secondary btn-sm" type="button" :disabled="!hasNext" @click="goToPage(totalPages)">
              Last »
            </button>
          </div>
        </footer>
      </section>
    </div>
  </AppShell>
</template>

<style scoped>
.page-head {
  position: relative;
  z-index: 2;
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  gap: var(--space-24);
}

.eyebrow {
  color: var(--color-ash-gray);
  font-size: var(--text-label);
  letter-spacing: 0.5px;
  text-transform: uppercase;
}

.page-head h1 {
  margin-top: var(--space-6);
  font-size: var(--text-heading);
}

.lede {
  margin-top: var(--space-6);
  color: var(--color-graphite);
  font-size: var(--text-ui);
}

.queue {
  position: relative;
  margin-top: var(--space-32);
}

/* A soft wash that fades out before the table; no rectangle edges, no blur band over content. */
.queue::before {
  position: absolute;
  z-index: 0;
  inset: -120px 4% auto 4%;
  height: 260px;
  border-radius: var(--radius-pill);
  background: var(--gradient-aurora);
  filter: blur(64px);
  opacity: 0.16;
  pointer-events: none;
  content: '';
  -webkit-mask-image: linear-gradient(to bottom, #000 35%, transparent 100%);
  mask-image: linear-gradient(to bottom, #000 35%, transparent 100%);
}

.window {
  position: relative;
  z-index: 1;
  /* Not `hidden`: the phase popover must be able to escape a short window (e.g. zero results). */
  overflow: visible;
  border-radius: var(--radius-card);
  background: var(--color-paper);
  box-shadow: var(--shadow-product-window);
}

.window-head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-16);
  padding: var(--space-16) var(--space-24);
  border-bottom: 1px solid var(--color-hairline);
}

.window-head h2 {
  font-size: var(--text-body);
  font-weight: var(--weight-medium);
  letter-spacing: 0;
  white-space: nowrap;
}

.filters {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-8);
  margin-left: auto;
}

.input-search {
  width: 260px;
}

.select .input {
  height: 32px;
  padding-right: var(--space-8);
}

.menu {
  position: relative;
}

.menu-summary {
  display: inline-flex;
  align-items: center;
  gap: var(--space-8);
  height: 32px;
  padding: 0 var(--space-10);
  cursor: pointer;
  list-style: none;
  white-space: nowrap;
}

.menu-summary::-webkit-details-marker {
  display: none;
}

.caret {
  color: var(--color-ash-gray);
  font-size: 10px;
}

.menu-panel {
  position: absolute;
  z-index: 20;
  top: calc(100% + 4px);
  left: 0;
  width: 240px;
  max-height: min(60vh, 360px);
  overflow: auto;
  overscroll-behavior: contain;
  padding: var(--space-8);
  border-radius: var(--radius-inner);
  background: var(--color-paper);
  box-shadow: var(--shadow-product-window);
}

.menu-item {
  display: flex;
  align-items: center;
  gap: var(--space-8);
  padding: 6px 8px;
  border-radius: var(--radius-nav);
  color: var(--color-graphite);
  font-size: var(--text-nav);
  cursor: pointer;
}

.menu-item:hover {
  background: var(--color-mist-panel);
  color: var(--color-ink);
}

.menu-clear {
  margin-top: var(--space-6);
  padding: 6px 8px;
  font-size: var(--text-date);
}

.menu-clear-x {
  display: inline-grid;
  place-items: center;
  width: 16px;
  height: 16px;
  padding: 0;
  border: 0;
  border-radius: 50%;
  background: var(--color-chip-gray);
  color: var(--color-graphite);
  font-size: 12px;
  line-height: 1;
  cursor: pointer;
}

.menu-clear-x:hover {
  background: var(--color-pressed-gray);
  color: var(--color-ink);
}

.toggle {
  display: inline-flex;
  align-items: center;
  gap: var(--space-6);
  height: 32px;
  padding: 0 var(--space-10);
  border-radius: var(--radius-button);
  color: var(--color-graphite);
  font-size: var(--text-nav);
  cursor: pointer;
  box-shadow: var(--shadow-hairline-lift);
}

/* One scrollbar: the page scrolls, not the table. Horizontal scrolling only where the table cannot fit. */
.table-wrap {
  overflow: visible;
  transition: opacity 0.15s var(--ease-out);
}

@media (max-width: 1080px) {
  .table-wrap {
    overflow-x: auto;
  }
}

.table-wrap.is-busy {
  opacity: 0.6;
}

.table {
  /* Fixed layout: the table takes the window's width and cells truncate, instead of widening to fit long names. */
  width: 100%;
  min-width: 900px;
  border-collapse: collapse;
  table-layout: fixed;
}

.table th:nth-child(1),
.table td:nth-child(1) {
  width: 44px;
}

.table th:nth-child(2) {
  width: 190px;
}

.table th:nth-child(5) {
  width: 130px;
}

.table th:nth-child(7),
.table th:nth-child(8) {
  width: 128px;
}

.table th {
  padding: var(--space-10) var(--space-16);
  border-bottom: 1px solid var(--color-hairline);
  color: var(--color-ash-gray);
  font-size: var(--text-label);
  font-weight: var(--weight-medium);
  letter-spacing: 0.5px;
  text-align: left;
  text-transform: uppercase;
  white-space: nowrap;
}

.table td {
  padding: var(--space-10) var(--space-16);
  border-bottom: 1px solid var(--color-hairline);
  color: var(--color-ink);
  font-size: var(--text-ui);
  vertical-align: middle;
}

.row {
  cursor: pointer;
  transition: background 0.15s var(--ease-out);
}

.row:hover {
  background: var(--color-mist-panel);
}

.row:hover .ref-link {
  color: var(--color-signal-blue);
}

.cell-ref {
  white-space: nowrap;
}

.ref-link {
  color: var(--color-ink);
  text-decoration: none;
}

.ref-link:focus-visible {
  outline: 2px solid var(--focus-ring);
  outline-offset: 2px;
  border-radius: var(--radius-kbd);
}

.flag {
  margin-left: var(--space-6);
  color: var(--color-regression-tomato);
  font-size: 9px;
  vertical-align: middle;
}

.primary,
.secondary {
  display: block;
}

/* Long names truncate; the full value is in the cell's title attribute. */
.truncate {
  display: block;
  max-width: 100%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.col-num {
  width: 44px;
  text-align: right;
}

.foot-left {
  display: flex;
  align-items: center;
  gap: var(--space-16);
}

.page-size {
  display: flex;
  align-items: center;
  gap: var(--space-6);
  color: var(--color-graphite);
  font-size: var(--text-date);
}

.input-size {
  width: 70px;
  height: 30px;
  padding: 0 var(--space-6);
}

.page-label {
  padding: 0 var(--space-6);
  white-space: nowrap;
}

.secondary {
  margin-top: 2px;
  color: var(--color-ash-gray);
  font-size: var(--text-date);
}

.quiet {
  color: var(--color-ash-gray);
}

.nowrap {
  white-space: nowrap;
}

.stage {
  display: inline-flex;
  align-items: center;
  max-width: 100%;
  height: 22px;
  padding: 0 8px;
  overflow: hidden;
  border-radius: var(--radius-pill);
  font-size: 11px;
  font-weight: var(--weight-medium);
  text-overflow: ellipsis;
  white-space: nowrap;
}

.is-open {
  background: var(--color-signal-wash);
  color: var(--color-signal-blue);
}

.is-hold {
  background: var(--color-regression-wash);
  color: var(--color-regression-tomato);
}

.is-done {
  background: var(--color-patch-wash);
  color: var(--color-patch-green);
}

.is-cancel {
  background: var(--color-chip-gray);
  color: var(--color-graphite);
}

.empty {
  padding: var(--space-40) var(--space-24);
  color: var(--color-graphite);
  text-align: center;
}

.skeleton .bar {
  display: block;
  width: 60%;
  height: 8px;
  border-radius: var(--radius-pill);
  background: var(--color-chip-gray);
}

.w-40 {
  width: 40%;
}
.w-50 {
  width: 50%;
}
.w-60 {
  width: 60%;
}
.w-70 {
  width: 70%;
}
.w-80 {
  width: 80%;
}

.state {
  padding: var(--space-40) var(--space-24);
  text-align: center;
}

.state-error {
  color: var(--color-regression-tomato);
}

.state-error p {
  margin-bottom: var(--space-12);
}

.window-foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-16);
  padding: var(--space-12) var(--space-24);
  border-top: 1px solid var(--color-hairline);
}

.pager {
  display: flex;
  gap: var(--space-8);
}

.btn-sm {
  height: 30px;
  padding: 0 var(--space-12);
}

.btn-link {
  border: 0;
  background: none;
  color: var(--color-signal-blue);
  font: inherit;
  cursor: pointer;
  text-decoration: underline;
}

@media (max-width: 720px) {
  .page-head {
    flex-direction: column;
    align-items: flex-start;
  }

  .filters {
    width: 100%;
    margin-left: 0;
  }

  .input-search {
    width: 100%;
  }
}
</style>
