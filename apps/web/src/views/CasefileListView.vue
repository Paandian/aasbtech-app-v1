<script setup lang="ts">
import { FRAUD_STATUS_LABELS, LEGACY_STAGES, type LegacyStageCode } from '@aasb/contracts';
import { useQuery, useQueryClient } from '@tanstack/vue-query';
import { computed, ref, watch } from 'vue';
import { RouterLink, useRoute, useRouter } from 'vue-router';

import {
  listCasefiles,
  exportCasefiles,
  getCasefileStats,
  searchCasefiles,
  type CasefileFilters,
} from '../api/casefiles';
import { ApiError } from '../api/client';
import { getMasterReference, listAdjusters } from '../api/reference';
import AppShell from '../components/AppShell.vue';
import CasefileSearchDialog from '../components/CasefileSearchDialog.vue';
import NewCasefileDialog from '../components/NewCasefileDialog.vue';
import StagePill from '../components/StagePill.vue';
import { useDismissableDetails } from '../composables/useDismissableDetails';
import { formatBusinessDate, formatQuantity, formatTimestamp, stageLabel } from '../lib/format';
import { useAuthStore } from '../stores/auth';
import { useToastStore } from '../stores/toast';

import type { CasefileCreateResult } from '@aasb/contracts';

const props = withDefaults(defineProps<{ advanced?: boolean }>(), { advanced: false });

const auth = useAuthStore();
const route = useRoute();
const router = useRouter();
const queryClient = useQueryClient();
const toast = useToastStore();

const searchInput = ref('');
const search = ref('');
const branchFilter = ref<number | ''>('');
const departmentFilter = ref<number | ''>('');
const classificationFilter = ref<number | ''>('');
const insurerFilter = ref<number | ''>('');
const receivedFrom = ref('');
const receivedTo = ref('');
const adjusterFilter = ref('');
const statusFilter = ref<LegacyStageCode | ''>('');
const vehicleNo = ref('');
const referenceNo = ref('');
const adjusterId = ref<number | ''>('');
const searchDialogId = ref<number | null>(null);
const exportBusy = ref(false);
const exportError = ref('');
const stages = ref<LegacyStageCode[]>([]);
const pageSize = ref(25);
const page = ref(1);
const sort = ref('-days');

/** Listing drill-down links carry branch/department/stage filters in the URL. */
function queryId(key: string): number | '' {
  const raw = route.query[key];
  const value = Number(raw);
  return Number.isSafeInteger(value) && value > 0 ? value : '';
}

function applyRouteQuery(): void {
  branchFilter.value = queryId('branch_id');
  departmentFilter.value = queryId('department_id');
  classificationFilter.value = queryId('file_classification_id');
  insurerFilter.value = queryId('insurer_id');

  const stage = typeof route.query['stage'] === 'string' ? route.query['stage'] : '';
  stages.value = LEGACY_STAGES.includes(stage as LegacyStageCode) ? [stage as LegacyStageCode] : [];

  if (typeof route.query['q'] === 'string') {
    searchInput.value = route.query['q'];
    search.value = route.query['q'].trim();
  }
  if (typeof route.query['sort'] === 'string' && route.query['sort'].length > 0) {
    sort.value = route.query['sort'];
  }
  page.value = 1;
}

watch(() => route.query, applyRouteQuery, { immediate: true });

watch(
  () => props.advanced,
  () => {
    // Home and Detail-Search are separate surfaces; never carry their filters or keyword across.
    sort.value = '-days';
    stages.value = [];
    statusFilter.value = '';
    searchInput.value = '';
    search.value = '';
    exportError.value = '';
    clearAdvanced();
    page.value = 1;
  },
  { flush: 'sync' },
);

type SortKey =
  | 'reference'
  | 'department'
  | 'insured'
  | 'vehicle'
  | 'insurer'
  | 'branch'
  | 'stage'
  | 'adjuster'
  | 'received'
  | 'tat'
  | 'days'
  | 'updated';

const SORT_OPTIONS: ReadonlyArray<{ key: SortKey; label: string; defaultDesc?: boolean }> = [
  { key: 'days', label: 'Days open', defaultDesc: true },
  { key: 'updated', label: 'Updated', defaultDesc: true },
  { key: 'received', label: 'Received', defaultDesc: true },
  { key: 'tat', label: 'TAT due' },
  { key: 'reference', label: 'Reference', defaultDesc: true },
  { key: 'department', label: 'Department' },
  { key: 'insured', label: 'Insured' },
  { key: 'vehicle', label: 'Vehicle' },
  { key: 'insurer', label: 'Insurer' },
  { key: 'branch', label: 'Branch' },
  { key: 'stage', label: 'Stage' },
  { key: 'adjuster', label: 'Adjuster' },
];

const filterMenu = ref<HTMLDetailsElement | null>(null);
const sortMenu = ref<HTMLDetailsElement | null>(null);

useDismissableDetails(filterMenu);
useDismissableDetails(sortMenu);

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

watch(
  [
    branchFilter,
    departmentFilter,
    classificationFilter,
    insurerFilter,
    receivedFrom,
    receivedTo,
    adjusterFilter,
    statusFilter,
    vehicleNo,
    referenceNo,
    adjusterId,
  ],
  () => {
    page.value = 1;
  },
);

watch(branchFilter, () => {
  adjusterId.value = '';
});

watch(pageSize, () => {
  page.value = 1;
});

/** Active and Archive are shortcuts over the existing stage filter; custom stages leave both tabs unselected. */
const archiveOnly = computed({
  get: () => stages.value.length === 2 && stages.value.includes('CLO') && stages.value.includes('CANC'),
  set: (on: boolean) => {
    stages.value = on ? ['CLO', 'CANC'] : [];
  },
});

const activeOnly = computed(() => stages.value.length === 0);

const stageFilterLabel = computed(() => {
  if (stages.value.length === 0) return 'All stages';
  if (stages.value.length === 1) {
    const code = stages.value[0];
    return code ? stageLabel(code) : 'All stages';
  }
  return `${String(stages.value.length)} stages`;
});

const currentSort = computed(() => {
  const raw = sort.value;
  const descending = raw.startsWith('-');
  return { key: (descending ? raw.slice(1) : raw) as SortKey, descending };
});

const currentSortLabel = computed(
  () => SORT_OPTIONS.find((option) => option.key === currentSort.value.key)?.label ?? 'Updated',
);

function isSorted(key: SortKey): boolean {
  return currentSort.value.key === key;
}

function ariaSort(key: SortKey): 'ascending' | 'descending' | 'none' {
  if (!isSorted(key)) return 'none';
  return currentSort.value.descending ? 'descending' : 'ascending';
}

function thAriaSort(keys: SortKey[]): 'ascending' | 'descending' | 'none' {
  const active = keys.find((key) => isSorted(key));
  return active ? ariaSort(active) : 'none';
}

function sortClass(key: SortKey): Record<string, boolean> {
  return {
    'is-active': isSorted(key),
    'is-asc': isSorted(key) && !currentSort.value.descending,
  };
}

function sortBy(key: SortKey): void {
  if (isSorted(key)) {
    sort.value = currentSort.value.descending ? key : `-${key}`;
  } else {
    const option = SORT_OPTIONS.find((row) => row.key === key);
    sort.value = option?.defaultDesc ? `-${key}` : key;
  }
  page.value = 1;
  if (sortMenu.value) sortMenu.value.open = false;
}

function selectScope(scope: 'active' | 'archive'): void {
  archiveOnly.value = scope === 'archive';
  page.value = 1;
}

/** Opening the stage popover should show the checked item, even when it is far down the list. */
function revealChecked(): void {
  const element = filterMenu.value;
  if (!element?.open) return;
  requestAnimationFrame(() => {
    element.querySelector<HTMLInputElement>('.menu-item input:checked')?.scrollIntoView({ block: 'nearest' });
  });
}

const filters = computed<CasefileFilters>(() => {
  const value: CasefileFilters = { page: page.value, page_size: pageSize.value, sort: sort.value };
  if (search.value) value.q = search.value;
  if (props.advanced) {
    if (statusFilter.value) value.stage = statusFilter.value;
    if (branchFilter.value !== '') value.branch_id = Number(branchFilter.value);
    if (departmentFilter.value !== '') value.department_id = Number(departmentFilter.value);
    if (classificationFilter.value !== '') value.file_classification_id = Number(classificationFilter.value);
    if (insurerFilter.value !== '') value.insurer_id = Number(insurerFilter.value);
    if (receivedFrom.value) value.received_from = receivedFrom.value;
    if (receivedTo.value) value.received_to = receivedTo.value;
    if (adjusterId.value !== '') value.adjuster_id = Number(adjusterId.value);
    if (adjusterFilter.value.trim()) value.adjuster = adjusterFilter.value.trim();
    if (vehicleNo.value.trim()) value.vehicle_no = vehicleNo.value.trim();
    if (referenceNo.value.trim()) value.reference = referenceNo.value.trim();
  } else if (stages.value.length > 0) {
    value.stage = [...stages.value];
  }
  return value;
});

const referenceQuery = useQuery({
  queryKey: ['reference', 'master'],
  queryFn: getMasterReference,
  enabled: computed(() => props.advanced),
});

const reference = computed(() => referenceQuery.data.value);
const branchOptions = computed(() => reference.value?.branches ?? []);
const departmentOptions = computed(() => reference.value?.departments ?? []);
const classificationOptions = computed(() => {
  const rows = reference.value?.classifications ?? [];
  return departmentFilter.value === ''
    ? rows
    : rows.filter((row) => row.department_id === Number(departmentFilter.value));
});
const insurerOptions = computed(() => reference.value?.insurers ?? []);

const assigneesQuery = useQuery({
  queryKey: computed(() => ['reference', 'adjusters', branchFilter.value]),
  queryFn: () => listAdjusters(Number(branchFilter.value)),
  enabled: computed(() => props.advanced && branchFilter.value !== ''),
});

const adjusterOptions = computed(() => assigneesQuery.data.value ?? []);

watch(departmentFilter, () => {
  if (
    classificationFilter.value !== '' &&
    !classificationOptions.value.some((row) => row.id === Number(classificationFilter.value))
  ) {
    classificationFilter.value = '';
  }
});

const statsQuery = useQuery({
  queryKey: ['casefiles', 'stats'],
  queryFn: getCasefileStats,
  enabled: computed(() => !props.advanced),
});
const stats = computed(() => statsQuery.data.value ?? null);

function statValue(value: number | undefined): string {
  return value === undefined ? '—' : formatQuantity(value);
}

function clearAdvanced(): void {
  branchFilter.value = '';
  departmentFilter.value = '';
  classificationFilter.value = '';
  insurerFilter.value = '';
  receivedFrom.value = '';
  receivedTo.value = '';
  adjusterFilter.value = '';
  adjusterId.value = '';
  statusFilter.value = '';
  vehicleNo.value = '';
  referenceNo.value = '';
}

const homeHasFilters = computed(() => searchInput.value.trim() !== '' || stages.value.length > 0);

function clearHomeFilters(): void {
  searchInput.value = '';
  search.value = '';
  stages.value = [];
  page.value = 1;
}

async function exportExcel(pageOnly = false): Promise<void> {
  if (exportBusy.value) return;
  exportBusy.value = true;
  exportError.value = '';
  try {
    const blob = await exportCasefiles(filters.value, pageOnly);
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `Report_${new Date().toISOString().slice(0, 10)}.xlsx`;
    link.rel = 'noopener';
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 0);
    toast.push(pageOnly ? 'Current page exported.' : 'Filtered casefiles exported.', 'success');
  } catch (error) {
    exportError.value = error instanceof Error ? error.message : 'Could not export the casefiles.';
  } finally {
    exportBusy.value = false;
  }
}

const { data, isPending, isError, error, refetch, isFetching } = useQuery({
  queryKey: computed(() => ['casefiles', props.advanced ? 'search' : 'list', filters.value]),
  queryFn: () => (props.advanced ? searchCasefiles(filters.value) : listCasefiles(filters.value)),
  /**
   * Keep the previous page while a filter/page changes, but never carry the tenant-wide search rows into the scoped
   * Home list (or the reverse). A flash of out-of-scope rows is a data leak even when the next request is correct.
   */
  placeholderData: (previousData, previousQuery) =>
    previousQuery?.queryKey[1] === (props.advanced ? 'search' : 'list') ? previousData : undefined,
});

const rows = computed(() => data.value?.data ?? []);
const total = computed(() => data.value?.meta.total ?? 0);
const totalPages = computed(() => Math.max(1, Math.ceil(total.value / pageSize.value)));
const showingFrom = computed(() => (total.value === 0 ? 0 : (page.value - 1) * pageSize.value + 1));
const showingTo = computed(() => Math.min(page.value * pageSize.value, total.value));
const hasPrevious = computed(() => page.value > 1);
const hasNext = computed(() => page.value < totalPages.value);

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
  if (props.advanced) {
    searchDialogId.value = id;
    return;
  }
  void router.push({ name: 'casefile', params: { id } });
}

const canCreate = computed(() => auth.hasPermission('casefile.create'));
const showCreate = ref(false);

function onCreated(result: CasefileCreateResult, openAfterSave: boolean): void {
  showCreate.value = false;
  // Feedback first; the list refresh must not delay or swallow the toast.
  toast.push(`Casefile ${result.reference} created.`, 'success', {
    label: 'Open',
    to: { name: 'casefile', params: { id: result.id } },
  });
  void queryClient.invalidateQueries({ queryKey: ['casefiles'] });
  if (openAfterSave) void router.push({ name: 'casefile', params: { id: result.id } });
}

const updatedDate = (value: string): string => formatTimestamp(value).slice(0, 10);
</script>

<template>
  <AppShell>
    <nav class="breadcrumb" aria-label="Breadcrumb">
      <RouterLink :to="{ name: 'casefiles' }">Casefiles</RouterLink>
      <span class="sep">/</span><span>{{ advanced ? 'Search' : 'Working queue' }}</span>
    </nav>

    <header class="list-head">
      <div>
        <div class="stage-line">
          <span class="pill pill-info"
            ><span class="dot"></span
            >{{ advanced ? 'Tenant-wide search' : archiveOnly ? 'Archive' : 'Working queue' }}</span
          >
          <span class="reference">{{ formatQuantity(total) }} files in scope</span>
        </div>
        <h1>{{ advanced ? 'Search' : 'Casefiles' }}</h1>
        <p class="lede">
          {{
            advanced
              ? 'Search every tenant file, active or archived. Open a read-only casefile summary or export the exact set.'
              : 'Every working file, the current holder and the next action. Active files first; closed and cancelled files appear in the archive.'
          }}
        </p>
      </div>
      <div class="list-head-actions">
        <RouterLink v-if="!advanced" class="btn btn-secondary" :to="{ name: 'casefile-search' }"> Search </RouterLink>
        <button v-if="canCreate && !advanced" class="btn btn-primary" type="button" @click="showCreate = true">
          New casefile
        </button>
      </div>
    </header>

    <section v-if="!advanced" class="queue-stats" aria-label="Queue summary">
      <div class="stat-card">
        <span class="stat-icon">
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M6 3h8l4 4v14H6z" />
            <path d="M14 3v5h5" />
          </svg>
        </span>
        <span
          ><span class="stat-value">{{ statValue(stats?.active) }}</span
          ><span class="stat-label">Active files</span></span
        >
      </div>
      <div class="stat-card">
        <span class="stat-icon green">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m5 13 4 4L19 7" /></svg>
        </span>
        <span
          ><span class="stat-value">{{ statValue(stats?.archived) }}</span
          ><span class="stat-label">Archived</span></span
        >
      </div>
      <div class="stat-card" title="Active files at or past their maximum effective TAT">
        <span class="stat-icon amber">
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <circle cx="12" cy="12" r="8" />
            <path d="M12 7v5l3 2" />
          </svg>
        </span>
        <span
          ><span class="stat-value">{{ statValue(stats?.tat_due_today) }}</span
          ><span class="stat-label">TAT due today</span></span
        >
      </div>
      <div class="stat-card" title="Files in NEW or PENDING DOCUMENTS (no branch yet)">
        <span class="stat-icon">
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <circle cx="9" cy="8" r="3" />
            <path d="M3 20c0-3 2.7-5 6-5s6 2 6 5M16 4.4a3 3 0 0 1 0 5.2M18 15c2 0 3.5 1.6 3.5 4" />
          </svg>
        </span>
        <span
          ><span class="stat-value">{{ statValue(stats?.new_pending) }}</span
          ><span class="stat-label">New / pending docs</span></span
        >
      </div>
    </section>

    <section v-if="advanced" class="search-panel" aria-label="Search filters">
      <div class="search-panel-head">
        <div>
          <span class="label">Filters</span>
          <p>Every filter combines. Search covers every tenant file, active and archived.</p>
        </div>
        <div class="search-panel-actions">
          <span v-if="isFetching && !isPending" class="updating" role="status" aria-live="polite">
            <span class="spinner" aria-hidden="true"></span>
            Updating
          </span>
          <button class="btn btn-secondary btn-sm" type="button" @click="clearAdvanced">Clear</button>
          <button class="btn btn-secondary btn-sm" type="button" :disabled="exportBusy" @click="exportExcel(true)">
            {{ exportBusy ? 'Preparing…' : 'Export current page' }}
          </button>
          <button class="btn btn-primary btn-sm" type="button" :disabled="exportBusy" @click="exportExcel(false)">
            {{ exportBusy ? 'Preparing…' : 'Export all (filtered)' }}
          </button>
        </div>
      </div>
      <div class="search-grid">
        <label class="field">
          <span class="field-label">Insurer</span>
          <select v-model="insurerFilter" class="input">
            <option value="">All insurers</option>
            <option v-for="insurer in insurerOptions" :key="insurer.id" :value="insurer.id">{{ insurer.name }}</option>
          </select>
        </label>
        <label class="field">
          <span class="field-label">Branch</span>
          <select v-model="branchFilter" class="input">
            <option value="">All branches</option>
            <option v-for="branch in branchOptions" :key="branch.id" :value="branch.id">
              {{ branch.code }} — {{ branch.name }}
            </option>
          </select>
        </label>
        <label class="field">
          <span class="field-label">Department</span>
          <select v-model="departmentFilter" class="input">
            <option value="">All departments</option>
            <option v-for="department in departmentOptions" :key="department.id" :value="department.id">
              {{ department.name }}
            </option>
          </select>
        </label>
        <label class="field">
          <span class="field-label">File classification</span>
          <select v-model="classificationFilter" class="input" :disabled="departmentFilter === ''">
            <option value="">{{ departmentFilter === '' ? 'Select department first' : 'All classifications' }}</option>
            <option v-for="row in classificationOptions" :key="row.id" :value="row.id">{{ row.code }}</option>
          </select>
        </label>
        <label class="field">
          <span class="field-label">Adjuster</span>
          <select v-model="adjusterId" class="input" :disabled="branchFilter === ''">
            <option value="">{{ branchFilter === '' ? 'Select branch first' : 'All adjusters' }}</option>
            <option v-for="assignee in adjusterOptions" :key="assignee.id" :value="assignee.id">
              {{ assignee.username || assignee.full_name }}
            </option>
          </select>
        </label>
        <label class="field">
          <span class="field-label">Status</span>
          <select v-model="statusFilter" class="input">
            <option value="">All statuses</option>
            <option v-for="code in LEGACY_STAGES" :key="code" :value="code">{{ stageLabel(code) }}</option>
          </select>
        </label>
        <label class="field">
          <span class="field-label">Vehicle no.</span>
          <input v-model="vehicleNo" class="input" type="search" placeholder="e.g. WNM9932" />
        </label>
        <label class="field">
          <span class="field-label">AASB reference</span>
          <input v-model="referenceNo" class="input" type="search" placeholder="AA/TPBI/BI/236982/26/KL" />
        </label>
        <label class="field">
          <span class="field-label">Start date (DOA)</span>
          <input v-model="receivedFrom" class="input" type="date" />
        </label>
        <label class="field">
          <span class="field-label">End date (DOA)</span>
          <input v-model="receivedTo" class="input" type="date" />
        </label>
      </div>
      <p v-if="exportError" class="form-error" role="alert">{{ exportError }}</p>
    </section>

    <div class="list-toolbar">
      <div v-if="!advanced" class="list-tabs" role="tablist" aria-label="File scope">
        <button
          class="list-tab"
          :class="{ 'is-active': activeOnly }"
          type="button"
          role="tab"
          :aria-selected="activeOnly"
          @click="selectScope('active')"
        >
          Active
        </button>
        <button
          class="list-tab"
          :class="{ 'is-active': archiveOnly }"
          type="button"
          role="tab"
          :aria-selected="archiveOnly"
          @click="selectScope('archive')"
        >
          Archive
        </button>
      </div>

      <div class="list-tools">
        <span v-if="!advanced && isFetching && !isPending" class="updating" role="status" aria-live="polite">
          <span class="spinner" aria-hidden="true"></span>
          Updating
        </span>

        <label class="input-wrap list-search">
          <svg class="search-icon" viewBox="0 0 24 24" aria-hidden="true">
            <circle cx="11" cy="11" r="6" />
            <path d="m16 16 5 5" />
          </svg>
          <span class="visually-hidden">Search claim no, vehicle, insured or reference</span>
          <input
            v-model="searchInput"
            class="input"
            type="search"
            :placeholder="
              advanced ? 'Keyword: reference, vehicle, insured or claim no' : 'Reference, insured or vehicle'
            "
            autocomplete="off"
          />
        </label>

        <details v-if="!advanced" ref="filterMenu" class="menu" @toggle="revealChecked">
          <summary class="btn btn-secondary tool-btn">
            <svg class="tool-icon" viewBox="0 0 24 24" aria-hidden="true">
              <path d="M4 6h16M7 12h10M10 18h4" />
            </svg>
            {{ stageFilterLabel }}
            <span
              v-if="stages.length > 0"
              class="clear-x"
              role="button"
              aria-label="Clear stages"
              @click.prevent.stop="stages = []"
              >×</span
            >
            <svg class="sort-caret" viewBox="0 0 24 24" aria-hidden="true">
              <path d="m6 9 6 6 6-6" />
            </svg>
          </summary>
          <div class="menu-panel">
            <p class="menu-label">Stage</p>
            <label v-for="code in LEGACY_STAGES" :key="code" class="menu-item">
              <input v-model="stages" type="checkbox" :value="code" />
              <span>{{ stageLabel(code) }}</span>
            </label>
            <button v-if="stages.length > 0" class="menu-clear" type="button" @click="stages = []">Clear stages</button>
          </div>
        </details>

        <details ref="sortMenu" class="menu sort-menu">
          <summary class="btn btn-secondary tool-btn">
            Sort: {{ currentSortLabel }}
            <svg class="sort-caret" viewBox="0 0 24 24" aria-hidden="true">
              <path d="m6 9 6 6 6-6" />
            </svg>
          </summary>
          <div class="menu-panel">
            <p class="menu-label">Sort by</p>
            <button
              v-for="option in SORT_OPTIONS"
              :key="option.key"
              class="menu-item"
              :class="{ 'is-selected': isSorted(option.key) }"
              type="button"
              @click="sortBy(option.key)"
            >
              <span>{{ option.label }}</span>
              <span v-if="isSorted(option.key)" class="sort-dir">{{ currentSort.descending ? '↓' : '↑' }}</span>
            </button>
          </div>
        </details>

        <button
          v-if="!advanced && homeHasFilters"
          class="btn btn-secondary btn-sm"
          type="button"
          @click="clearHomeFilters"
        >
          Clear
        </button>
      </div>
    </div>

    <div class="table-card">
      <div v-if="isError" class="state state-error" role="alert">
        <p>{{ errorMessage }}</p>
        <button class="btn btn-secondary btn-sm" type="button" @click="refetch()">Try again</button>
      </div>

      <template v-else>
        <div class="table-wrap" :class="{ 'is-busy': isFetching }">
          <table class="case-table">
            <caption class="visually-hidden">
              Casefiles. Every column is sortable; the current sort is
              {{
                currentSortLabel
              }},
              {{
                currentSort.descending ? 'descending' : 'ascending'
              }}.
            </caption>
            <colgroup>
              <col class="col-ref" />
              <col class="col-insured" />
              <col class="col-insurer" />
              <col class="col-stage" />
              <col class="col-adjuster" />
              <col class="col-received" />
              <col class="col-updated" />
            </colgroup>
            <thead>
              <tr>
                <th scope="col" :aria-sort="thAriaSort(['reference', 'department'])">
                  <div class="th-keys">
                    <button
                      class="sort-key"
                      :class="sortClass('reference')"
                      type="button"
                      aria-label="Sort by reference"
                      @click="sortBy('reference')"
                    >
                      Reference
                      <svg class="sort-caret" viewBox="0 0 24 24" aria-hidden="true">
                        <path d="m6 9 6 6 6-6" />
                      </svg>
                    </button>
                    <button
                      class="sort-key"
                      :class="sortClass('department')"
                      type="button"
                      aria-label="Sort by department"
                      @click="sortBy('department')"
                    >
                      Department
                      <svg class="sort-caret" viewBox="0 0 24 24" aria-hidden="true">
                        <path d="m6 9 6 6 6-6" />
                      </svg>
                    </button>
                  </div>
                </th>
                <th scope="col" :aria-sort="thAriaSort(['insured', 'vehicle'])">
                  <div class="th-keys">
                    <button
                      class="sort-key"
                      :class="sortClass('insured')"
                      type="button"
                      aria-label="Sort by insured"
                      @click="sortBy('insured')"
                    >
                      Insured
                      <svg class="sort-caret" viewBox="0 0 24 24" aria-hidden="true">
                        <path d="m6 9 6 6 6-6" />
                      </svg>
                    </button>
                    <button
                      class="sort-key"
                      :class="sortClass('vehicle')"
                      type="button"
                      aria-label="Sort by vehicle"
                      @click="sortBy('vehicle')"
                    >
                      Vehicle
                      <svg class="sort-caret" viewBox="0 0 24 24" aria-hidden="true">
                        <path d="m6 9 6 6 6-6" />
                      </svg>
                    </button>
                  </div>
                </th>
                <th scope="col" :aria-sort="thAriaSort(['insurer', 'branch'])">
                  <div class="th-keys">
                    <button
                      class="sort-key"
                      :class="sortClass('insurer')"
                      type="button"
                      aria-label="Sort by insurer"
                      @click="sortBy('insurer')"
                    >
                      Insurer
                      <svg class="sort-caret" viewBox="0 0 24 24" aria-hidden="true">
                        <path d="m6 9 6 6 6-6" />
                      </svg>
                    </button>
                    <button
                      class="sort-key"
                      :class="sortClass('branch')"
                      type="button"
                      aria-label="Sort by branch"
                      @click="sortBy('branch')"
                    >
                      Branch
                      <svg class="sort-caret" viewBox="0 0 24 24" aria-hidden="true">
                        <path d="m6 9 6 6 6-6" />
                      </svg>
                    </button>
                  </div>
                </th>
                <th scope="col" :aria-sort="ariaSort('stage')">
                  <button
                    class="sort-key"
                    :class="sortClass('stage')"
                    type="button"
                    aria-label="Sort by stage"
                    @click="sortBy('stage')"
                  >
                    Stage
                    <svg class="sort-caret" viewBox="0 0 24 24" aria-hidden="true">
                      <path d="m6 9 6 6 6-6" />
                    </svg>
                  </button>
                </th>
                <th scope="col" :aria-sort="ariaSort('adjuster')">
                  <button
                    class="sort-key"
                    :class="sortClass('adjuster')"
                    type="button"
                    aria-label="Sort by adjuster"
                    @click="sortBy('adjuster')"
                  >
                    Adjuster
                    <svg class="sort-caret" viewBox="0 0 24 24" aria-hidden="true">
                      <path d="m6 9 6 6 6-6" />
                    </svg>
                  </button>
                </th>
                <th scope="col" :aria-sort="thAriaSort(['received', 'days'])">
                  <div class="th-keys">
                    <button
                      class="sort-key"
                      :class="sortClass('received')"
                      type="button"
                      aria-label="Sort by date of assignment"
                      @click="sortBy('received')"
                    >
                      DOA
                      <svg class="sort-caret" viewBox="0 0 24 24" aria-hidden="true">
                        <path d="m6 9 6 6 6-6" />
                      </svg>
                    </button>
                    <button
                      class="sort-key"
                      :class="sortClass('days')"
                      type="button"
                      aria-label="Sort by days open"
                      title="Whole days since the date of assignment"
                      @click="sortBy('days')"
                    >
                      Days
                      <svg class="sort-caret" viewBox="0 0 24 24" aria-hidden="true">
                        <path d="m6 9 6 6 6-6" />
                      </svg>
                    </button>
                  </div>
                </th>
                <th scope="col" :aria-sort="ariaSort('updated')">
                  <button
                    class="sort-key"
                    :class="sortClass('updated')"
                    type="button"
                    aria-label="Sort by last updated"
                    title="Last time this casefile was changed"
                    @click="sortBy('updated')"
                  >
                    Last updated
                    <svg class="sort-caret" viewBox="0 0 24 24" aria-hidden="true">
                      <path d="m6 9 6 6 6-6" />
                    </svg>
                  </button>
                </th>
              </tr>
            </thead>

            <tbody v-if="isPending">
              <tr v-for="row in 8" :key="row" class="skeleton">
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
                <td colspan="7" class="empty">
                  No casefiles match these filters.
                  <button
                    v-if="search || stages.length > 0 || advanced"
                    class="btn-link"
                    type="button"
                    @click="
                      searchInput = '';
                      search = '';
                      stages = [];
                      clearAdvanced();
                    "
                  >
                    Clear filters
                  </button>
                </td>
              </tr>
            </tbody>

            <tbody v-else>
              <tr
                v-for="row in rows"
                :key="row.id"
                class="row"
                :class="{
                  'is-closed': row.legacy_stage === 'CLO' || row.legacy_stage === 'CANC',
                  'is-branch-accept': row.legacy_stage === 'BRAC',
                  'is-tat-alert': row.tat_state === 'alert',
                  'is-tat-overdue': row.tat_state === 'overdue',
                }"
                @click="open(row.id)"
              >
                <td class="case-ref">
                  <button
                    v-if="advanced"
                    class="ref-link mono ref-button"
                    type="button"
                    :title="row.reference"
                    @click.stop="open(row.id)"
                  >
                    {{ row.reference }}
                  </button>
                  <RouterLink
                    v-else
                    class="ref-link ref-anchor mono"
                    :to="{ name: 'casefile', params: { id: row.id } }"
                    :title="row.reference"
                    @click.stop
                  >
                    {{ row.reference }}
                  </RouterLink>
                </td>
                <td>
                  <div class="case-name" :title="row.insured_name ?? ''">{{ row.insured_name ?? '—' }}</div>
                  <div v-if="row.vehicle_no" class="case-sub mono" :title="row.vehicle_no.toUpperCase()">
                    {{ row.vehicle_no.toUpperCase() }}
                  </div>
                </td>
                <td>
                  <div class="case-name" :title="row.insurer_name ?? ''">{{ row.insurer_name ?? '—' }}</div>
                  <div class="case-branch" :title="row.branch_name ?? ''">{{ row.branch_name ?? '—' }}</div>
                </td>
                <td>
                  <div class="stage-stack">
                    <StagePill :code="row.legacy_stage" short />
                    <span
                      class="fraud-chip"
                      :class="{
                        'is-genuine': row.fraud_status === 'GENUINE',
                        'is-suspected': row.fraud_status === 'SUSPECTED_FRAUD',
                        'is-fraud': row.fraud_status === 'FRAUD',
                      }"
                      :title="FRAUD_STATUS_LABELS[row.fraud_status]"
                    >
                      <svg viewBox="0 0 24 24" aria-hidden="true">
                        <path d="M12 3 20 6v5c0 5-3.4 8.4-8 10-4.6-1.6-8-5-8-10V6z" />
                      </svg>
                      {{ FRAUD_STATUS_LABELS[row.fraud_status] }}
                    </span>
                  </div>
                </td>
                <td>
                  <span class="case-owner" :title="row.adjuster_name ?? ''">{{ row.adjuster_name ?? '—' }}</span>
                </td>
                <td class="col-date col-doa">
                  <div>{{ formatBusinessDate(row.received_at) }}</div>
                  <span
                    v-if="row.days_open !== null"
                    class="tat-age"
                    :class="`is-${row.tat_state}`"
                    :title="
                      row.tat_alert_days === null
                        ? `${row.days_open} days open; no TAT threshold, so it is not due`
                        : `${row.days_open} days open; alert at ${row.tat_alert_days}, overdue at ${row.tat_max_days}`
                    "
                    >{{ row.days_open }} days</span
                  >
                </td>
                <td class="col-date" :title="formatTimestamp(row.updated_at)">{{ updatedDate(row.updated_at) }}</td>
              </tr>
            </tbody>
          </table>
        </div>

        <footer class="table-foot">
          <div class="foot-left">
            <span class="foot-count">
              {{ formatQuantity(showingFrom) }}–{{ formatQuantity(showingTo) }} of {{ formatQuantity(total) }}
            </span>
            <label class="page-size">
              <span>Rows</span>
              <select v-model.number="pageSize" class="input input-size">
                <option :value="25">25</option>
                <option :value="50">50</option>
                <option :value="100">100</option>
              </select>
              <span>per page</span>
            </label>
          </div>
          <div class="pager" aria-label="Pagination">
            <button class="btn btn-secondary btn-xs" type="button" :disabled="!hasPrevious" @click="goToPage(1)">
              « First
            </button>
            <button class="btn btn-secondary btn-xs" type="button" :disabled="!hasPrevious" @click="goToPage(page - 1)">
              Previous
            </button>
            <span class="page-label">Page {{ page }} of {{ totalPages }}</span>
            <button class="btn btn-secondary btn-xs" type="button" :disabled="!hasNext" @click="goToPage(page + 1)">
              Next
            </button>
            <button class="btn btn-secondary btn-xs" type="button" :disabled="!hasNext" @click="goToPage(totalPages)">
              Last »
            </button>
          </div>
        </footer>
      </template>
    </div>

    <NewCasefileDialog v-if="showCreate" @close="showCreate = false" @created="onCreated" />
    <CasefileSearchDialog v-if="searchDialogId !== null" :casefile-id="searchDialogId" @close="searchDialogId = null" />
  </AppShell>
</template>

<style scoped>
.breadcrumb {
  display: flex;
  align-items: center;
  gap: var(--space-6);
  color: var(--color-ash-gray);
  font-size: var(--text-date);
}

.breadcrumb .sep {
  color: var(--color-fog-gray);
}

.breadcrumb a {
  color: var(--color-graphite);
  text-decoration: none;
}

.breadcrumb a:hover {
  color: var(--color-ink);
}

.list-head {
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  gap: var(--space-24);
  margin-top: var(--space-12);
}

.stage-line {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: var(--space-8);
}

.pill {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 22px;
  padding: 0 9px;
  border-radius: var(--radius-pill);
  font-size: 11px;
  font-weight: var(--weight-medium);
  white-space: nowrap;
}

.pill-info {
  background: var(--color-info-wash);
  color: var(--color-primary);
}

.dot {
  width: 5px;
  height: 5px;
  border-radius: 50%;
  background: currentColor;
}

.reference {
  display: inline-flex;
  align-items: center;
  height: 28px;
  padding: 0 11px;
  border: 1px solid var(--color-hairline-strong);
  border-radius: var(--radius-pill);
  background: var(--color-paper);
  color: var(--color-ink);
  font-size: 14px;
  font-variant-numeric: tabular-nums;
  font-weight: var(--weight-medium);
}

.list-head h1 {
  margin-top: var(--space-6);
  font-size: var(--text-heading);
}

.lede {
  max-width: 68ch;
  margin-top: var(--space-6);
  color: var(--color-graphite);
  font-size: var(--text-ui);
}

.list-head-actions {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-8);
}

.queue-stats {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: var(--space-12);
  margin-top: var(--space-24);
}

.stat-card {
  display: flex;
  align-items: center;
  gap: var(--space-12);
  padding: var(--space-16);
  border: 1px solid var(--color-hairline);
  border-radius: var(--radius-card);
  background: var(--color-paper);
}

.stat-icon {
  display: grid;
  width: 32px;
  height: 32px;
  flex: none;
  place-items: center;
  border-radius: 8px;
  background: var(--color-info-wash);
  color: var(--color-primary);
}

.stat-icon svg {
  width: 16px;
  height: 16px;
  fill: none;
  stroke: currentColor;
  stroke-linecap: round;
  stroke-linejoin: round;
  stroke-width: 1.7;
}

.stat-icon.green {
  background: var(--color-success-wash);
  color: var(--color-success);
}

.stat-icon.amber {
  background: var(--color-warning-wash);
  color: var(--color-warning);
}

.stat-value {
  display: block;
  font-family: var(--font-mono);
  font-size: 16px;
  font-weight: var(--weight-medium);
  line-height: 1.2;
}

.stat-label {
  color: var(--color-ash-gray);
  font-size: 12px;
}

.search-panel {
  margin-top: var(--space-24);
  border: 1px solid var(--color-hairline);
  border-radius: var(--radius-card);
  background: var(--color-paper);
}

.search-panel-head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-12);
  padding: var(--space-12) var(--space-16);
  border-bottom: 1px solid var(--color-hairline);
  background: var(--color-mist-panel);
  border-radius: var(--radius-card) var(--radius-card) 0 0;
}

.search-panel-head .label {
  color: var(--color-ink);
  font-size: var(--text-label);
  font-weight: var(--weight-medium);
  letter-spacing: 0.6px;
  text-transform: uppercase;
}

.search-panel-head p {
  margin-top: 2px;
  color: var(--color-ash-gray);
  font-size: var(--text-date);
}

.search-panel-actions {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-8);
}

.search-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(180px, 1fr));
  gap: var(--space-12);
  padding: var(--space-16);
}

.search-panel .form-error {
  padding: 0 var(--space-16) var(--space-12);
}

.list-toolbar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-12);
  margin-top: var(--space-24);
  padding: var(--space-8);
  border: 1px solid var(--color-hairline);
  border-radius: var(--radius-card);
  background: var(--color-mist-panel);
}

.list-tabs {
  display: inline-flex;
  gap: 2px;
  padding: 2px;
  border-radius: var(--radius-nav);
  background: var(--color-chip-gray);
}

.list-tab {
  height: 28px;
  padding: 0 12px;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: var(--color-graphite);
  font-size: var(--text-date);
  font-weight: var(--weight-medium);
  cursor: pointer;
}

.list-tab:hover {
  color: var(--color-ink);
}

.list-tab.is-active {
  background: var(--color-paper);
  color: var(--color-ink);
  box-shadow: 0 1px 2px rgba(0, 0, 0, 0.06);
}

.list-tools {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-8);
  margin-left: auto;
}

.updating {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  color: var(--color-ash-gray);
  font-size: 11px;
  white-space: nowrap;
}

.spinner {
  width: 12px;
  height: 12px;
  border: 2px solid var(--color-chip-gray);
  border-top-color: var(--color-primary);
  border-radius: 50%;
  animation: spin 0.7s linear infinite;
}

@keyframes spin {
  to {
    transform: rotate(360deg);
  }
}

@media (prefers-reduced-motion: reduce) {
  .spinner {
    animation: none;
  }
}

.input-wrap {
  position: relative;
  display: inline-flex;
  align-items: center;
}

.search-icon {
  position: absolute;
  left: 10px;
  width: 14px;
  height: 14px;
  fill: none;
  stroke: var(--color-fog-gray);
  stroke-width: 1.8;
  stroke-linecap: round;
  pointer-events: none;
}

.list-search .input {
  width: 300px;
  height: 32px;
  padding-left: 30px;
  border-color: var(--color-hairline);
  background: var(--color-paper);
  font-size: 12px;
}

.tool-btn {
  height: 32px;
  padding: 0 9px;
  border: 0;
  box-shadow: var(--shadow-hairline-lift);
  font-size: 12px;
  cursor: pointer;
  list-style: none;
}

.tool-btn::-webkit-details-marker {
  display: none;
}

.tool-icon {
  width: 13px;
  height: 13px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.8;
  stroke-linecap: round;
}

.clear-x {
  display: inline-grid;
  width: 15px;
  height: 15px;
  place-items: center;
  border-radius: 50%;
  background: var(--color-chip-gray);
  color: var(--color-graphite);
  font-size: 12px;
  line-height: 1;
}

.menu {
  position: relative;
}

.menu-panel {
  position: absolute;
  z-index: 20;
  top: calc(100% + 6px);
  left: 0;
  width: 240px;
  max-height: min(60vh, 360px);
  overflow: auto;
  overscroll-behavior: contain;
  padding: var(--space-6);
  border: 1px solid var(--color-hairline);
  border-radius: var(--radius-inner);
  background: var(--color-paper);
  box-shadow: var(--shadow-product-window);
}

.menu-label {
  padding: 4px 8px 6px;
  color: var(--color-ash-gray);
  font-size: 10px;
  font-weight: var(--weight-medium);
  letter-spacing: 0.45px;
  text-transform: uppercase;
}

.menu-item {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-8);
  width: 100%;
  padding: 7px 8px;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: var(--color-graphite);
  font-size: var(--text-date);
  text-align: left;
  cursor: pointer;
}

label.menu-item {
  justify-content: flex-start;
  gap: var(--space-8);
}

.menu-item:hover {
  background: var(--color-mist-panel);
  color: var(--color-ink);
}

.menu-item.is-selected {
  background: var(--color-info-wash);
  color: var(--color-primary);
  font-weight: var(--weight-medium);
}

.menu-item input {
  accent-color: var(--color-primary);
}

.sort-dir {
  font-family: var(--font-mono);
  font-size: 11px;
}

.menu-clear {
  width: 100%;
  margin-top: 4px;
  padding: 7px 8px;
  border: 0;
  border-top: 1px solid var(--color-hairline);
  border-radius: 0;
  background: transparent;
  color: var(--color-graphite);
  font-size: var(--text-date);
  text-align: left;
  cursor: pointer;
}

.menu-clear:hover {
  color: var(--color-ink);
}

.table-card {
  overflow: hidden;
  margin-top: var(--space-12);
  border: 1px solid var(--color-hairline);
  border-radius: var(--radius-card);
  background: var(--color-paper);
}

.table-wrap {
  overflow-x: auto;
}

.table-wrap.is-busy {
  opacity: 0.65;
  transition: opacity 120ms ease;
}

.case-table {
  width: 100%;
  min-width: 1040px;
  border-collapse: collapse;
  table-layout: fixed;
  text-align: left;
}

.col-ref {
  width: 19%;
}

.col-insured {
  width: 19%;
}

.col-insurer {
  width: 20%;
}

.col-stage {
  width: 12%;
}

.col-adjuster {
  width: 12%;
}

.col-received,
.col-updated {
  width: 9%;
}

.case-table th {
  padding: 0;
  border-bottom: 1px solid var(--color-hairline);
  background: var(--color-mist-panel);
  color: var(--color-ash-gray);
  font-size: 11px;
  font-weight: var(--weight-medium);
  letter-spacing: 0.4px;
  text-transform: uppercase;
  vertical-align: bottom;
  white-space: nowrap;
}

.case-table th:hover {
  background: #f5f9fd;
}

.th-keys {
  display: inline-flex;
  align-items: center;
  padding: 8px 12px;
}

.th-keys .sort-key + .sort-key {
  margin-left: 8px;
  padding-left: 8px;
  border-left: 1px solid #d9d9d9;
}

.sort-key {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  padding: 8px 12px;
  border: 0;
  background: none;
  color: var(--color-ash-gray);
  font: inherit;
  font-size: 11px;
  letter-spacing: 0.4px;
  text-transform: uppercase;
  white-space: nowrap;
  cursor: pointer;
  transition: color 140ms var(--ease-out);
}

.th-keys .sort-key {
  padding: 0;
}

.sort-key:hover {
  color: var(--color-ink);
}

.sort-key:focus-visible {
  border-radius: 3px;
  outline: 2px solid var(--focus-ring);
  outline-offset: 2px;
}

.sort-caret {
  width: 11px;
  height: 11px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.8;
  stroke-linecap: round;
  stroke-linejoin: round;
  opacity: 0.32;
  transition:
    transform 160ms var(--ease-out),
    opacity 160ms var(--ease-out);
}

.sort-key.is-active {
  color: var(--color-primary);
}

.sort-key.is-active .sort-caret {
  opacity: 1;
}

.sort-key.is-active.is-asc .sort-caret {
  transform: rotate(180deg);
}

.case-table td {
  padding: 11px 12px;
  border-bottom: 1px solid var(--color-hairline);
  color: var(--color-graphite);
  font-size: var(--text-date);
  vertical-align: middle;
}

.case-table tr:last-child td {
  border-bottom: 0;
}

.case-table tbody tr {
  position: relative;
  cursor: pointer;
}

.case-table tbody tr.is-closed {
  background: #fbfdfc;
}

.case-table tbody tr:hover {
  background: #eef5fc;
}

.case-table tbody tr:focus-within {
  outline: 2px solid var(--focus-ring);
  outline-offset: -2px;
}

.case-ref {
  color: var(--color-ink);
  font-family: var(--font-mono);
  font-size: var(--text-date);
  white-space: nowrap;
}

.ref-link {
  color: var(--color-primary);
  text-decoration: none;
}

.ref-anchor::after {
  position: absolute;
  z-index: 1;
  inset: 0;
  content: '';
}

.ref-anchor:focus-visible {
  outline: none;
}

.ref-button {
  padding: 0;
  border: 0;
  background: none;
  cursor: pointer;
  font: inherit;
  text-align: left;
}

.ref-button:focus-visible {
  border-radius: 2px;
  outline: 2px solid var(--focus-ring);
  outline-offset: 2px;
}

.case-name {
  overflow: hidden;
  color: var(--color-ink);
  font-weight: var(--weight-medium);
  text-overflow: ellipsis;
  white-space: nowrap;
}

.case-sub {
  margin-top: 2px;
  color: var(--color-ash-gray);
  font-size: 11px;
}

.case-branch {
  margin-top: 2px;
  overflow: hidden;
  color: var(--color-ash-gray);
  font-size: 11px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.case-owner {
  display: inline-block;
  max-width: 100%;
  overflow: hidden;
  text-overflow: ellipsis;
  text-transform: uppercase;
  white-space: nowrap;
}

.col-date {
  color: var(--color-graphite);
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

.col-doa > div {
  line-height: 1.25;
}

.tat-age {
  display: inline-block;
  margin-top: 3px;
  padding: 2px 7px;
  border-radius: var(--radius-pill);
  background: var(--color-chip-gray);
  color: var(--color-ash-gray);
  font-family: var(--font-mono);
  font-size: 11px;
  font-weight: var(--weight-medium);
  line-height: 1.35;
}

.tat-age.is-ok {
  background: var(--color-success-wash);
  color: var(--color-success);
}

.tat-age.is-alert {
  background: var(--color-warning-wash);
  color: var(--color-warning-strong);
}

.tat-age.is-overdue {
  background: var(--color-danger-wash);
  color: var(--color-danger-strong);
}

.case-table tbody tr.is-tat-alert td:first-child {
  box-shadow: inset 6px 0 0 #d97706;
}

.case-table tbody tr.is-tat-overdue td:first-child {
  box-shadow: inset 6px 0 0 #b42318;
}

/* Branch acceptance is the branch's own blocker, so it gets the brand-blue edge above the TAT colours. */
.case-table tbody tr.is-branch-accept td:first-child {
  box-shadow: inset 6px 0 0 var(--color-primary);
}

.stage-stack {
  display: grid;
  justify-items: start;
  gap: 4px;
}

.fraud-chip {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  padding: 1px 6px 1px 4px;
  border-radius: var(--radius-pill);
  font-size: 10px;
  font-weight: var(--weight-medium);
  line-height: 1.4;
  white-space: nowrap;
}

.fraud-chip svg {
  width: 11px;
  height: 11px;
  fill: none;
  stroke: currentColor;
  stroke-linecap: round;
  stroke-linejoin: round;
  stroke-width: 1.8;
}

.fraud-chip.is-genuine {
  background: var(--color-success-wash);
  color: var(--color-success);
}

.fraud-chip.is-suspected {
  background: var(--color-warning-wash);
  color: var(--color-warning-strong);
}

.fraud-chip.is-fraud {
  background: var(--color-danger-wash);
  color: var(--color-danger-strong);
}

.table-foot {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-12);
  padding: 10px var(--space-16);
  border-top: 1px solid var(--color-hairline);
  color: var(--color-ash-gray);
  font-size: var(--text-date);
}

.foot-left {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-16);
}

.foot-count {
  font-variant-numeric: tabular-nums;
}

.page-size {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}

.input-size {
  width: 66px;
  height: 26px;
  padding: 0 4px;
  font-size: 11px;
}

.pager {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px;
}

.page-label {
  padding: 0 6px;
  white-space: nowrap;
}

.empty {
  padding: var(--space-32) var(--space-16);
  color: var(--color-graphite);
  text-align: center;
}

.empty .btn-link {
  margin-left: var(--space-6);
}

.state {
  padding: var(--space-24);
}

.state-error {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-12);
  color: var(--color-danger);
}

.skeleton .bar {
  display: block;
  height: 10px;
  border-radius: 4px;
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

@media (max-width: 900px) {
  .queue-stats {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}

@media (max-width: 720px) {
  .list-head {
    flex-direction: column;
    align-items: flex-start;
  }

  .queue-stats {
    grid-template-columns: 1fr;
  }

  .search-grid {
    grid-template-columns: 1fr;
  }

  .list-toolbar {
    padding: var(--space-8);
  }

  .list-tools {
    width: 100%;
    margin-left: 0;
  }

  .list-search {
    width: 100%;
  }

  .list-search .input {
    width: 100%;
  }

  .sort-menu .menu-panel {
    top: auto;
    right: 0;
    bottom: calc(100% + 6px);
    left: auto;
  }

  .table-card {
    border: 0;
    background: transparent;
  }

  .table-wrap {
    overflow: visible;
  }

  .case-table {
    display: block;
    min-width: 0;
    table-layout: auto;
  }

  .case-table colgroup {
    display: none;
  }

  .case-table thead {
    display: none;
  }

  .case-table tbody {
    display: grid;
    gap: 10px;
  }

  .case-table tbody tr {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 10px 12px;
    padding: 14px;
    border: 1px solid var(--color-hairline);
    border-radius: 10px;
    background: var(--color-paper);
  }

  .case-table tbody tr.is-closed {
    background: #f7fbf8;
  }

  .case-table tbody tr.is-tat-alert {
    border-left: 6px solid #d97706;
  }

  .case-table tbody tr.is-tat-overdue {
    border-left: 6px solid #b42318;
  }

  .case-table tbody tr.is-branch-accept {
    border-left: 6px solid var(--color-primary);
  }

  .case-table tbody tr.is-tat-alert td:first-child,
  .case-table tbody tr.is-tat-overdue td:first-child,
  .case-table tbody tr.is-branch-accept td:first-child {
    box-shadow: none;
  }

  .case-table td {
    display: block;
    padding: 0;
    border: 0;
  }

  .case-table td:nth-child(1),
  .case-table td:nth-child(2),
  .case-table td:nth-child(3),
  .case-table td:nth-child(4) {
    grid-column: 1 / -1;
  }

  .case-table td:nth-child(5),
  .case-table td:nth-child(6),
  .case-table td:nth-child(7) {
    display: flex;
    flex-direction: column;
    gap: 2px;
    padding-top: 8px;
    border-top: 1px solid var(--color-hairline);
  }

  .case-table td:nth-child(5)::before,
  .case-table td:nth-child(6)::before,
  .case-table td:nth-child(7)::before {
    color: var(--color-ash-gray);
    font-size: 11px;
    font-weight: var(--weight-medium);
    letter-spacing: 0.4px;
    text-transform: uppercase;
  }

  .case-table td:nth-child(5)::before {
    content: 'Adjuster';
  }

  .case-table td:nth-child(6)::before {
    content: 'Received';
  }

  .case-table td:nth-child(7)::before {
    content: 'Updated';
  }

  .case-name {
    white-space: normal;
  }

  .table-foot {
    margin-top: var(--space-12);
    padding-inline: 0;
    border-top: 0;
  }
}
</style>
