<script setup lang="ts">
import { useQuery } from '@tanstack/vue-query';
import { computed, ref, watch } from 'vue';
import { RouterLink, useRoute, useRouter } from 'vue-router';

import { downloadReport, listReportPeople, listReports, runReport } from '../api/reports';
import { getMasterReference } from '../api/reference';
import AppShell from '../components/AppShell.vue';
import { currentClaimMonth } from '../lib/claims';
import { formatTimestamp } from '../lib/format';
import { useAuthStore } from '../stores/auth';
import { useToastStore } from '../stores/toast';

import type { ReportCode, ReportQuery, ReportResult, ReportValue } from '@aasb/contracts';

const route = useRoute();
const router = useRouter();
const auth = useAuthStore();
const toast = useToastStore();

const AUTO_REPORTS: readonly ReportCode[] = [
  'closed-files',
  'ratio-insurer-dept',
  'outstanding-insurer',
  'outstanding-branch',
  'outstanding-days-insurer',
  'outstanding-days-branch',
  'outstanding-master',
  'outstanding-by-adjuster-date',
  'received-month-insurer',
];

const code = computed<ReportCode>(() => (route.params['code'] as ReportCode | undefined) ?? 'closed-files');
const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kuala_Lumpur' });
const month = ref(currentClaimMonth());
const departmentId = ref<number | ''>('');
const classificationId = ref<number | ''>('');
const classificationIds = ref<number[]>([]);
const insurerId = ref<number | ''>('');
const insurerIds = ref<number[]>([]);
const branchId = ref<number | ''>('');
const adjusterId = ref<number | ''>('');
const clerkId = ref<number | ''>('');
const asOf = ref(today);
const dateFrom = ref('');
const dateTo = ref('');
const exporting = ref(false);
const filterError = ref('');

const catalogueQuery = useQuery({ queryKey: ['reports', 'catalogue'], queryFn: listReports });
const referenceQuery = useQuery({ queryKey: ['reference', 'master'], queryFn: getMasterReference });

const catalogue = computed(() => catalogueQuery.data.value?.data ?? []);
const reportItem = computed(() => catalogue.value.find((item) => item.code === code.value));
const master = computed(() => referenceQuery.data.value);
const canExport = computed(() => auth.hasPermission('report.export'));

const showDepartment = computed(
  () =>
    !['closed-by-adjuster-date', 'closed-by-adjuster-month', 'closed-by-clerk-date', 'closed-by-clerk-month'].includes(
      code.value,
    ),
);
const showClassification = showDepartment;
const multiClassification = computed(() => ['ratio-insurer-dept', 'ratio-branch'].includes(code.value));
const showMonth = computed(
  () =>
    ![
      'outstanding-days-insurer',
      'outstanding-days-branch',
      'outstanding-master',
      'closed-by-adjuster-date',
      'closed-by-clerk-date',
      'outstanding-by-adjuster-date',
      'received-days-insurer',
    ].includes(code.value),
);
const showDateRange = computed(() =>
  ['outstanding-days-branch', 'closed-by-adjuster-date', 'closed-by-clerk-date', 'received-days-insurer'].includes(
    code.value,
  ),
);
const showAsOf = computed(() =>
  ['outstanding-days-insurer', 'outstanding-master', 'outstanding-by-adjuster-date'].includes(code.value),
);
const showInsurer = computed(() => code.value === 'compliance-table');
const showInsurerMulti = computed(() => code.value === 'ratio-calculator-insurer');
const showBranch = computed(() =>
  ['closed-by-adjuster-date', 'closed-by-adjuster-month', 'outstanding-by-adjuster-date'].includes(code.value),
);
const showAdjuster = computed(() =>
  ['closed-by-adjuster-date', 'closed-by-adjuster-month', 'outstanding-by-adjuster-date'].includes(code.value),
);
const showClerk = computed(() => ['closed-by-clerk-date', 'closed-by-clerk-month'].includes(code.value));

const applied = ref<ReportQuery | null>(null);

const classificationsForDepartment = computed(() => {
  const all = master.value?.classifications ?? [];
  if (departmentId.value === '') return [];
  return all.filter((item) => item.department_id === departmentId.value);
});

const peopleQuery = useQuery({
  queryKey: computed(() => ['reports', 'people', showClerk.value ? 'CLERK' : 'ADJUSTER', branchId.value]),
  queryFn: () =>
    listReportPeople(showClerk.value ? 'CLERK' : 'ADJUSTER', branchId.value === '' ? null : branchId.value),
  enabled: computed(() => showAdjuster.value || showClerk.value),
});
const people = computed(() => peopleQuery.data.value ?? []);

function defaultFilters(): ReportQuery | null {
  if (!AUTO_REPORTS.includes(code.value)) return null;
  return {
    ...(showMonth.value ? { month: month.value } : {}),
    ...(showAsOf.value ? { as_of: asOf.value } : {}),
  };
}

watch(
  code,
  () => {
    filterError.value = '';
    applied.value = defaultFilters();
  },
  { immediate: true },
);

watch(departmentId, () => {
  classificationId.value = '';
  classificationIds.value = [];
});

watch(showClerk, () => {
  adjusterId.value = '';
  clerkId.value = '';
});

const reportQuery = useQuery({
  queryKey: computed(() => ['reports', code.value, applied.value]),
  queryFn: () => runReport(code.value, applied.value ?? {}),
  enabled: computed(() => applied.value !== null && catalogue.value.some((item) => item.code === code.value)),
  retry: false,
});

const report = computed<ReportResult | undefined>(() => reportQuery.data.value);
const errorMessage = computed(() => {
  const value = reportQuery.error.value;
  return value instanceof Error ? value.message : 'Could not run this report.';
});

function buildFilters(): ReportQuery | null {
  if (showMonth.value && month.value === '') return null;
  if (showDateRange.value && (dateFrom.value === '' || dateTo.value === '')) return null;
  if (showAsOf.value && asOf.value === '') return null;
  if (code.value === 'ratio-branch' && departmentId.value === '') return null;
  if (code.value === 'compliance-table' && (insurerId.value === '' || departmentId.value === '')) return null;
  if (code.value === 'ratio-calculator-insurer' && (departmentId.value === '' || insurerIds.value.length === 0)) {
    return null;
  }
  if (['closed-by-adjuster-date', 'closed-by-adjuster-month'].includes(code.value)) {
    if (branchId.value === '' || adjusterId.value === '') return null;
  }
  if (['closed-by-clerk-date', 'closed-by-clerk-month'].includes(code.value) && clerkId.value === '') return null;

  const classificationValue = multiClassification.value
    ? classificationIds.value
    : classificationId.value === ''
      ? []
      : [Number(classificationId.value)];

  return {
    ...(showMonth.value ? { month: month.value } : {}),
    ...(showAsOf.value ? { as_of: asOf.value } : {}),
    ...(showDateRange.value ? { date_from: dateFrom.value, date_to: dateTo.value } : {}),
    ...(showDepartment.value && departmentId.value !== '' ? { department_id: Number(departmentId.value) } : {}),
    ...(showClassification.value && classificationValue.length > 0
      ? multiClassification.value
        ? { classification_ids: classificationValue.join(',') }
        : { classification_id: classificationValue[0] }
      : {}),
    ...(showInsurer.value && insurerId.value !== '' ? { insurer_id: Number(insurerId.value) } : {}),
    ...(showInsurerMulti.value && insurerIds.value.length > 0 ? { insurer_ids: insurerIds.value.join(',') } : {}),
    ...(showBranch.value && branchId.value !== '' ? { branch_id: Number(branchId.value) } : {}),
    ...(showAdjuster.value && adjusterId.value !== '' ? { adjuster_id: Number(adjusterId.value) } : {}),
    ...(showClerk.value && clerkId.value !== '' ? { clerk_id: Number(clerkId.value) } : {}),
  };
}

function generate(): void {
  const filters = buildFilters();
  if (filters === null) {
    filterError.value = 'Complete the required filters above before generating this report.';
    return;
  }
  filterError.value = '';
  applied.value = filters;
}

function cell(value: ReportValue | undefined): string {
  if (value === undefined || value === null) return '—';
  if (typeof value === 'number') return value.toLocaleString('en-MY');
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  return value;
}

function selectReport(next: ReportCode): void {
  void router.push({ name: 'reports', params: { code: next } });
}

async function exportWorkbook(): Promise<void> {
  if (exporting.value || applied.value === null) return;
  exporting.value = true;
  try {
    await downloadReport(code.value, applied.value, `${code.value}.xlsx`);
  } catch (caught) {
    toast.push(caught instanceof Error ? caught.message : 'Could not export the report.', 'error');
  } finally {
    exporting.value = false;
  }
}
</script>

<template>
  <AppShell>
    <nav class="breadcrumb" aria-label="Breadcrumb">
      <RouterLink :to="{ name: 'casefiles' }">Casefiles</RouterLink>
      <span class="sep">/</span><span>Compliance reports</span>
    </nav>

    <header class="report-head">
      <div>
        <div class="eyebrow">
          <span class="dot" aria-hidden="true" />
          Reporting office
          <span v-if="report" class="reference">{{ report.meta.row_count }} rows</span>
        </div>
        <h1>Compliance reports</h1>
        <p class="lede">
          The V3 management reports, computed from one shared casefile metric set. Every Excel export reproduces the V3
          template, including titles, colours, fonts, totals and filename.
        </p>
      </div>
    </header>

    <div class="report-layout">
      <aside class="report-nav" aria-label="Report catalogue">
        <p class="nav-label">Reports</p>
        <button
          v-for="item in catalogue"
          :key="item.code"
          class="report-link"
          :class="{ 'is-active': item.code === code }"
          type="button"
          @click="selectReport(item.code)"
        >
          <span>{{ item.title }}</span>
          <small>{{ item.formats.join(' · ').toUpperCase() }}</small>
        </button>
        <p v-if="catalogueQuery.isPending.value" class="quiet">Loading catalogue…</p>
        <p v-else-if="catalogue.length === 0" class="quiet">No reports are available for your role.</p>
      </aside>

      <section class="report-panel" aria-live="polite">
        <p v-if="catalogueQuery.isError.value" class="notice notice--error">Could not load the report catalogue.</p>
        <p v-else-if="!reportItem" class="notice notice--error">That report is not available in this slice.</p>

        <template v-else>
          <div class="panel-head">
            <div>
              <h2>{{ reportItem.title.replace(/^\d+\.\s*/, '') }}</h2>
              <p>{{ reportItem.definition }}</p>
            </div>
            <span class="format-chip">XLSX</span>
          </div>

          <form class="filters" @submit.prevent="generate">
            <label v-if="showDepartment" class="field">
              <span>Department</span>
              <select v-model="departmentId">
                <option value="">All departments</option>
                <option v-for="item in master?.departments ?? []" :key="item.id" :value="item.id">
                  {{ item.name }}
                </option>
              </select>
            </label>

            <label v-if="showClassification && !multiClassification" class="field">
              <span>File classification</span>
              <select v-model="classificationId" :disabled="departmentId === ''">
                <option value="">All classifications</option>
                <option v-for="item in classificationsForDepartment" :key="item.id" :value="item.id">
                  {{ item.code }}
                </option>
              </select>
            </label>

            <label v-if="multiClassification" class="field field--wide">
              <span>File classifications</span>
              <select v-model="classificationIds" multiple size="4" :disabled="departmentId === ''">
                <option v-for="item in classificationsForDepartment" :key="item.id" :value="item.id">
                  {{ item.code }}
                </option>
              </select>
              <small>Empty means all; hold Ctrl/Cmd to select more than one.</small>
            </label>

            <label v-if="showInsurer" class="field">
              <span>Insurer</span>
              <select v-model="insurerId">
                <option value="">Choose an insurer</option>
                <option v-for="item in master?.insurers ?? []" :key="item.id" :value="item.id">
                  {{ item.name }}
                </option>
              </select>
            </label>

            <label v-if="showInsurerMulti" class="field field--wide">
              <span>Insurers</span>
              <select v-model="insurerIds" multiple size="5">
                <option v-for="item in master?.insurers ?? []" :key="item.id" :value="item.id">
                  {{ item.name }}
                </option>
              </select>
              <small>Select at least one; the workbook has one sheet per insurer.</small>
            </label>

            <label v-if="showBranch" class="field">
              <span>Branch</span>
              <select v-model="branchId">
                <option value="">All branches</option>
                <option v-for="item in master?.branches ?? []" :key="item.id" :value="item.id">
                  {{ item.name }}
                </option>
              </select>
            </label>

            <label v-if="showAdjuster" class="field">
              <span>Adjuster</span>
              <select v-model="adjusterId" :disabled="peopleQuery.isPending.value">
                <option value="">All adjusters</option>
                <option v-for="person in people" :key="person.id" :value="person.id">{{ person.name }}</option>
              </select>
            </label>

            <label v-if="showClerk" class="field">
              <span>Clerk</span>
              <select v-model="clerkId" :disabled="peopleQuery.isPending.value">
                <option value="">All clerks</option>
                <option v-for="person in people" :key="person.id" :value="person.id">{{ person.name }}</option>
              </select>
            </label>

            <label v-if="showMonth" class="field">
              <span>Month</span>
              <input v-model="month" type="month" required />
            </label>

            <label v-if="showAsOf" class="field">
              <span>As of date</span>
              <input v-model="asOf" type="date" required />
            </label>

            <label v-if="showDateRange" class="field">
              <span>From date</span>
              <input v-model="dateFrom" type="date" required />
            </label>

            <label v-if="showDateRange" class="field">
              <span>To date</span>
              <input v-model="dateTo" type="date" required />
            </label>

            <div class="filter-actions">
              <button class="btn btn-secondary" type="submit">Generate report</button>
              <button
                class="btn btn-primary"
                type="button"
                :disabled="!canExport || exporting || applied === null"
                @click="exportWorkbook"
              >
                {{ exporting ? 'Preparing…' : 'Export to Excel' }}
              </button>
            </div>
          </form>

          <p v-if="filterError" class="notice notice--error">{{ filterError }}</p>
          <p v-else-if="applied === null" class="notice">Choose the filters and press Generate report.</p>
          <p v-if="reportQuery.isFetching.value" class="notice">Running report…</p>
          <p v-else-if="reportQuery.isError.value" class="notice notice--error">{{ errorMessage }}</p>

          <template v-else-if="report">
            <div class="result-head">
              <div>
                <h3>{{ report.title }}</h3>
                <p>
                  {{ report.subtitle }}
                  <span class="quiet"> · Generated {{ formatTimestamp(report.generated_at) }}</span>
                </p>
              </div>
              <div class="grand-total">
                <span>Grand total</span>
                <strong>{{ report.grand_total ?? 0 }}</strong>
              </div>
            </div>

            <p v-if="report.rows.length === 0" class="empty">No data found for the selected filters.</p>
            <div v-else class="table-wrap">
              <table class="report-table">
                <thead>
                  <tr>
                    <th
                      v-for="column in report.columns"
                      :key="column.key"
                      :class="[`is-${column.align}`, { 'is-emphasis': column.emphasis }]"
                    >
                      {{ column.label }}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  <tr v-for="(row, index) in report.rows" :key="index">
                    <td
                      v-for="column in report.columns"
                      :key="column.key"
                      :class="[`is-${column.align}`, { 'is-emphasis': column.emphasis }]"
                    >
                      {{ cell(row[column.key]) }}
                    </td>
                  </tr>
                </tbody>
                <tfoot v-if="report.totals">
                  <tr>
                    <td
                      v-for="column in report.columns"
                      :key="column.key"
                      :class="[`is-${column.align}`, { 'is-emphasis': column.emphasis }]"
                    >
                      {{ cell(report.totals[column.key]) }}
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>

            <p v-if="report.meta.notes?.length" class="notes">{{ report.meta.notes.join(' · ') }}</p>
          </template>
        </template>
      </section>
    </div>
  </AppShell>
</template>

<style scoped>
.breadcrumb {
  display: flex;
  align-items: center;
  gap: 7px;
  margin-bottom: var(--space-12);
  color: var(--color-ash-gray);
  font-size: var(--text-date);
}

.breadcrumb a {
  color: var(--color-primary);
  text-decoration: none;
}

.sep {
  opacity: 0.55;
}

.report-head {
  margin-bottom: var(--space-24);
}

.eyebrow {
  display: flex;
  align-items: center;
  gap: 7px;
  color: var(--color-ash-gray);
  font-size: 10px;
  letter-spacing: 0.08em;
  text-transform: uppercase;
}

.dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: var(--color-primary);
}

.reference {
  color: var(--color-primary);
  font-family: var(--font-mono);
  letter-spacing: 0;
}

h1 {
  margin: 4px 0 0;
  color: var(--color-ink);
  font-size: 29px;
  font-weight: var(--weight-w550);
  letter-spacing: -0.02em;
}

.lede {
  max-width: 760px;
  margin: 7px 0 0;
  color: var(--color-graphite);
  font-size: var(--text-date);
  line-height: 1.55;
}

.report-layout {
  display: grid;
  grid-template-columns: 250px minmax(0, 1fr);
  align-items: start;
  gap: var(--space-24);
}

.report-nav {
  position: sticky;
  top: 88px;
  display: grid;
  gap: 3px;
  padding: 12px;
  border: 1px solid var(--color-hairline);
  border-radius: var(--radius-card);
  background: var(--color-paper);
}

.nav-label {
  margin: 0 0 6px;
  padding: 0 8px;
  color: var(--color-ash-gray);
  font-size: 10px;
  font-weight: var(--weight-medium);
  letter-spacing: 0.08em;
  text-transform: uppercase;
}

.report-link {
  display: grid;
  gap: 2px;
  padding: 9px 8px;
  border: 0;
  border-radius: var(--radius-nav);
  background: transparent;
  color: var(--color-graphite);
  font: inherit;
  font-size: var(--text-date);
  text-align: left;
  cursor: pointer;
}

.report-link small {
  color: var(--color-ash-gray);
  font-size: 9px;
  letter-spacing: 0.06em;
}

.report-link:hover,
.report-link.is-active {
  background: var(--color-info-wash);
  color: var(--color-primary);
}

.report-panel {
  min-width: 0;
}

.panel-head {
  display: flex;
  align-items: start;
  justify-content: space-between;
  gap: 16px;
  padding: 0 0 14px;
}

.panel-head h2 {
  margin: 0;
  color: var(--color-ink);
  font-size: 18px;
  font-weight: var(--weight-w550);
}

.panel-head p {
  max-width: 720px;
  margin: 5px 0 0;
  color: var(--color-graphite);
  font-size: var(--text-date);
  line-height: 1.5;
}

.format-chip {
  flex: none;
  padding: 3px 8px;
  border: 1px solid var(--color-hairline);
  border-radius: var(--radius-pill);
  color: var(--color-primary);
  font-family: var(--font-mono);
  font-size: 10px;
}

.filters {
  display: flex;
  flex-wrap: wrap;
  align-items: end;
  gap: 12px;
  margin-bottom: 18px;
  padding: 14px;
  border: 1px solid var(--color-hairline);
  border-radius: var(--radius-card);
  background: var(--color-mist-panel);
}

.field {
  display: grid;
  gap: 5px;
  min-width: 180px;
}

.field span {
  color: var(--color-ash-gray);
  font-size: 10px;
  font-weight: var(--weight-medium);
  letter-spacing: 0.06em;
  text-transform: uppercase;
}

.field select,
.field input {
  height: 34px;
  padding: 0 10px;
  border: 1px solid var(--color-hairline);
  border-radius: var(--radius-inner);
  background: var(--color-paper);
  color: var(--color-ink);
  font: inherit;
  font-size: var(--text-date);
}

.field--wide {
  min-width: 240px;
}

.field select[multiple] {
  height: auto;
  min-height: 86px;
  padding: 4px;
}

.field small {
  color: var(--color-ash-gray);
  font-size: 10px;
  line-height: 1.4;
}

.field select:disabled {
  color: var(--color-ash-gray);
  background: var(--color-mist-panel);
}

.filter-actions {
  display: flex;
  gap: 8px;
  margin-left: auto;
}

.notice {
  margin: 0 0 12px;
  padding: 12px 14px;
  border: 1px solid var(--color-hairline);
  border-radius: var(--radius-inner);
  background: var(--color-paper);
  color: var(--color-graphite);
  font-size: var(--text-date);
}

.notice--error {
  border-color: #f2b8ae;
  background: var(--color-danger-wash);
  color: var(--color-danger-strong);
}

.result-head {
  display: flex;
  align-items: start;
  justify-content: space-between;
  gap: 18px;
  margin-bottom: 10px;
}

.result-head h3 {
  margin: 0;
  color: var(--color-ink);
  font-size: 15px;
  font-weight: var(--weight-w550);
}

.result-head p {
  margin: 4px 0 0;
  color: var(--color-graphite);
  font-size: var(--text-date);
}

.grand-total {
  display: grid;
  gap: 1px;
  min-width: 110px;
  padding: 8px 12px;
  border: 1px solid #cce8d9;
  border-radius: var(--radius-inner);
  background: var(--color-success-wash);
  text-align: right;
}

.grand-total span {
  color: var(--color-ash-gray);
  font-size: 9px;
  letter-spacing: 0.06em;
  text-transform: uppercase;
}

.grand-total strong {
  color: var(--color-success);
  font-family: var(--font-mono);
  font-size: 20px;
}

.table-wrap {
  overflow-x: auto;
  border: 1px solid var(--color-hairline);
  border-radius: var(--radius-card);
  background: var(--color-paper);
}

.report-table {
  width: 100%;
  border-collapse: collapse;
  font-size: var(--text-date);
}

.report-table th {
  padding: 10px 12px;
  border-bottom: 1px solid var(--color-hairline);
  background: var(--color-mist-panel);
  color: var(--color-ash-gray);
  font-size: 10px;
  font-weight: var(--weight-medium);
  letter-spacing: 0.05em;
  text-transform: uppercase;
  white-space: nowrap;
}

.report-table td {
  padding: 10px 12px;
  border-bottom: 1px solid var(--color-hairline);
  color: var(--color-ink);
  white-space: nowrap;
}

.report-table tbody tr:last-child td {
  border-bottom: 0;
}

.report-table tfoot td {
  border-top: 1px solid var(--color-hairline);
  border-bottom: 0;
  background: var(--color-mist-panel);
  font-weight: var(--weight-medium);
}

.is-right {
  text-align: right;
  font-variant-numeric: tabular-nums;
}

.is-center {
  text-align: center;
}

.is-left {
  text-align: left;
}

.is-emphasis {
  font-weight: 600;
}

.empty {
  margin: 0;
  padding: 28px 16px;
  border: 1px solid var(--color-hairline);
  border-radius: var(--radius-card);
  color: var(--color-ash-gray);
  text-align: center;
}

.notes {
  margin: 10px 0 0;
  color: var(--color-ash-gray);
  font-size: 10px;
}

.quiet {
  color: var(--color-ash-gray);
}

@media (max-width: 900px) {
  .report-layout {
    grid-template-columns: 1fr;
  }

  .report-nav {
    position: static;
  }

  .filter-actions {
    margin-left: 0;
  }
}
</style>
