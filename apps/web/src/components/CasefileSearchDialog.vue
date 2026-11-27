<script setup lang="ts">
import { useQuery } from '@tanstack/vue-query';
import { computed, ref, watch } from 'vue';

import { searchCasefileDetail } from '../api/casefiles';
import { downloadFinalReport } from '../api/documents';
import AppDialog from './AppDialog.vue';
import StagePill from './StagePill.vue';
import { formatBusinessDate, formatTimestamp, stageLabel } from '../lib/format';
import { useToastStore } from '../stores/toast';

import type { CasefileSearchDetail, Document } from '@aasb/contracts';

const props = defineProps<{ casefileId: number }>();
const emit = defineEmits<{ close: [] }>();

const toast = useToastStore();
const notified = ref(false);
const downloadBusy = ref<number | null>(null);

const {
  data: detail,
  isPending,
  isError,
  error,
} = useQuery({
  queryKey: ['casefile', 'search', props.casefileId],
  queryFn: () => searchCasefileDetail(props.casefileId),
});

watch(
  detail,
  (value) => {
    if (!value || notified.value) return;
    const count = value.final_reports.length;
    toast.push(
      count > 0 ? `${String(count)} final report(s) available` : 'No final reports found for this case',
      count > 0 ? 'success' : 'info',
    );
    notified.value = true;
  },
  { immediate: true },
);

const finalReports = computed<Document[]>(() => detail.value?.final_reports ?? []);

const errorMessage = computed(() =>
  error.value instanceof Error ? error.value.message : 'Could not load the casefile.',
);

const daysClass = computed(() => `is-${detail.value?.tat_state ?? 'none'}`);

const summary = computed(() => {
  const d = detail.value;
  if (!d) return null;
  return {
    doa: formatBusinessDate(d.received_at),
    days: d.days_open,
    branch: d.branch?.name ?? null,
    adjuster: activeName(d, 'ADJUSTER') ?? d.adjuster_name,
  };
});

function activeName(d: CasefileSearchDetail, role: 'ADJUSTER' | 'EDITOR' | 'CLERK'): string | null {
  return (
    d.assignments.find((assignment) => assignment.role_type === role && assignment.ended_at === null)?.user_name ?? null
  );
}

type Row = { label: string; value: string | null };

function rows(entries: Array<[string, unknown]>): Row[] {
  return entries
    .map(([label, value]) => ({
      label,
      value:
        value === null || value === undefined || value === ''
          ? null
          : typeof value === 'boolean'
            ? value
              ? 'On file'
              : 'Not on file'
            : String(value),
    }))
    .filter((row): row is Row => row.value !== null);
}

const date = (value: string | null): string | null => (value === null ? null : formatBusinessDate(value));

const groups = computed(() => {
  const d = detail.value;
  if (!d) return [];

  return [
    {
      title: 'File',
      tone: 'blue',
      rows: rows([
        ['Status', stageLabel(d.legacy_stage)],
        ['Created on', formatTimestamp(d.created_at)],
        ['Created by', d.created_by_name],
        ['Department', d.department?.name],
        ['File classification', d.file_classification?.name ?? d.file_classification?.id],
        ['Branch', d.branch ? `${d.branch.name} (${String(d.branch.id)})` : null],
        ['Insurer', d.insurer?.name],
        ['Handler', d.handler?.name],
        ['Adjuster', activeName(d, 'ADJUSTER') ?? d.adjuster_name],
        ['Editor', activeName(d, 'EDITOR')],
        ['Clerk in charge', activeName(d, 'CLERK')],
        ['Insurer ref no.', d.claim_no],
        ['Vehicle no.', d.vehicle_no?.toUpperCase()],
        ['Vehicle model', d.vehicle_model],
        ['Date of assignment', date(d.received_at)],
        ['Date of loss', date(d.date_of_loss)],
      ]),
    },
    {
      title: 'Loss and parties',
      tone: 'green',
      rows: rows([
        ['State of loss', d.state?.name],
        ['District', d.district?.name],
        ['Place of loss', d.place_of_loss],
        ['Postcode', d.postcode],
        ['Insured name', d.insured_name],
        ['Insured phone', d.insured_phone],
        ['Insured email', d.insured_email],
        ['Insured NRIC', d.insured_nric_on_file],
        ['Driver name', d.driver_name],
        ['Driver phone', d.driver_phone],
        ['Driver email', d.driver_email],
        ['Driver NRIC', d.driver_nric_on_file],
        ['Third party name', d.third_party_name],
        ['Third party phone', d.third_party_phone],
        ['Third party email', d.third_party_email],
        ['Third party NRIC', d.third_party_nric_on_file],
        ['Third party vehicle', d.third_party_vehicle_no?.toUpperCase()],
        ['Third party model', d.third_party_vehicle_model],
        ['Policy no.', d.policy_no],
        ['Cover from', date(d.cover_from)],
        ['Cover to', date(d.cover_to)],
        ['Police report no.', d.police_report_no],
        ['Police report date', date(d.police_report_date)],
      ]),
    },
    {
      title: 'Representation',
      tone: 'amber',
      rows: rows([
        ['Solicitor', d.solicitor_name],
        ['Solicitor phone', d.solicitor_phone],
        ['Solicitor email', d.solicitor_email],
        ['Counsel', d.counsel_name],
        ['Counsel phone', d.counsel_phone],
        ['Counsel email', d.counsel_email],
        ['Third party solicitor', d.third_party_solicitor],
        ['Third party solicitor email', d.third_party_solicitor_email],
      ]),
    },
    {
      title: 'Timeline and invoice',
      tone: 'violet',
      rows: rows([
        ['Insurer assigned', date(d.insurer_assigned_at)],
        ['Invoiced', date(d.invoiced_at)],
        ['Invoice no.', d.invoice_no],
        ['Invoice total', d.invoice_total === null ? null : `RM ${d.invoice_total}`],
        ['Invoice note', d.invoice_fee_note],
        ['Dispatched', date(d.dispatched_at)],
        ['Closed', date(d.closed_at)],
        ['Cancelled', date(d.cancelled_at)],
        ['Cancel reason', d.cancel_reason],
        ['Insurer comment', d.insurer_comment],
        ['Flag reason', d.flag_reason],
        ['Claim total', d.claim === null ? null : `RM ${d.claim.total}`],
      ]),
    },
  ];
});

async function download(report: Document): Promise<void> {
  if (downloadBusy.value !== null) return;
  downloadBusy.value = report.id;
  try {
    await downloadFinalReport(report);
    toast.push('Final report downloaded.', 'success');
  } catch (caught) {
    toast.push(caught instanceof Error ? caught.message : 'Could not download the final report.', 'error');
  } finally {
    downloadBusy.value = null;
  }
}
</script>

<template>
  <AppDialog
    :title="detail ? `Details of ${detail.reference}` : 'Casefile details'"
    subtitle="Read-only Detail-Search result. Tenant-wide access; the normal casefile page keeps its scope."
    tone="info"
    xl
    @close="emit('close')"
  >
    <div v-if="isPending" class="state">Loading casefile…</div>
    <div v-else-if="isError" class="state state-error" role="alert">
      {{ errorMessage }}
    </div>

    <template v-else-if="detail">
      <div class="search-detail">
        <aside class="reports-rail" aria-label="Final reports">
          <div class="rail-head">
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M6 3h8l4 4v14H6z" />
              <path d="M14 3v5h5" />
            </svg>
            <span>Final reports</span>
            <span class="rail-count">{{ finalReports.length }}</span>
          </div>
          <p v-if="finalReports.length === 0" class="rail-empty">No final reports found for this case.</p>
          <div v-else class="report-list">
            <button
              v-for="report in finalReports"
              :key="report.id"
              class="report-item"
              type="button"
              :disabled="downloadBusy !== null"
              @click="download(report)"
            >
              <span class="report-name">{{ report.document_type_name ?? report.original_name }}</span>
              <span class="report-meta">{{ formatTimestamp(report.uploaded_at) }}</span>
              <span v-if="report.remark" class="report-remark">{{ report.remark }}</span>
              <span class="report-action">Download</span>
            </button>
          </div>
        </aside>

        <div class="detail-main">
          <div class="summary-strip">
            <StagePill :code="detail.legacy_stage" />
            <span class="summary-item"
              ><span>DOA</span><strong>{{ summary?.doa ?? '—' }}</strong></span
            >
            <span class="summary-item">
              <span>Days</span>
              <strong class="days-pill" :class="daysClass">{{ summary?.days ?? 0 }} days</strong>
            </span>
            <span class="summary-item"
              ><span>Branch</span><strong>{{ summary?.branch ?? '—' }}</strong></span
            >
            <span class="summary-item"
              ><span>Adjuster</span><strong>{{ summary?.adjuster ?? '—' }}</strong></span
            >
          </div>

          <div class="detail-groups">
            <section v-for="group in groups" :key="group.title" class="detail-card" :class="`tone-${group.tone}`">
              <header>
                <span class="card-dot" aria-hidden="true"></span>
                <h3>{{ group.title }}</h3>
              </header>
              <dl>
                <div v-for="row in group.rows" :key="row.label" class="detail-row">
                  <dt>{{ row.label }}</dt>
                  <dd>{{ row.value }}</dd>
                </div>
              </dl>
            </section>
          </div>
        </div>
      </div>
    </template>

    <template #footer>
      <button class="btn btn-secondary" type="button" @click="emit('close')">Close</button>
    </template>
  </AppDialog>
</template>

<style scoped>
.state {
  padding: var(--space-24);
}

.state-error {
  color: var(--color-danger);
}

.search-detail {
  display: grid;
  grid-template-columns: 260px minmax(0, 1fr);
  align-items: start;
  gap: var(--space-16);
}

.reports-rail {
  position: sticky;
  top: 0;
  overflow: hidden;
  border: 1px solid var(--color-hairline);
  border-radius: var(--radius-card);
  background: var(--color-paper);
}

.rail-head {
  display: flex;
  align-items: center;
  gap: 7px;
  padding: 10px 12px;
  border-bottom: 1px solid var(--color-hairline);
  background: var(--color-info-wash);
  color: var(--color-primary);
  font-size: var(--text-date);
  font-weight: var(--weight-medium);
}

.rail-head svg {
  width: 15px;
  height: 15px;
  flex: none;
  fill: none;
  stroke: currentColor;
  stroke-linecap: round;
  stroke-linejoin: round;
  stroke-width: 1.7;
}

.rail-count {
  display: inline-grid;
  min-width: 20px;
  height: 20px;
  margin-left: auto;
  padding: 0 5px;
  place-items: center;
  border-radius: var(--radius-pill);
  background: var(--color-paper);
  color: var(--color-primary);
  font-family: var(--font-mono);
  font-size: 11px;
}

.rail-empty {
  padding: 12px;
  color: var(--color-ash-gray);
  font-size: var(--text-date);
  line-height: 1.5;
}

.report-list {
  display: grid;
  max-height: 62vh;
  overflow: auto;
}

.report-item {
  display: grid;
  gap: 2px;
  padding: 9px 12px;
  border: 0;
  border-bottom: 1px solid var(--color-hairline);
  background: var(--color-paper);
  color: var(--color-ink);
  text-align: left;
  cursor: pointer;
}

.report-item:last-child {
  border-bottom: 0;
}

.report-item:hover {
  background: var(--color-mist-panel);
}

.report-name {
  font-size: var(--text-date);
  font-weight: var(--weight-medium);
  overflow-wrap: anywhere;
}

.report-meta {
  color: var(--color-ash-gray);
  font-size: 11px;
}

.report-remark {
  color: var(--color-graphite);
  font-size: 11px;
}

.report-action {
  margin-top: 3px;
  color: var(--color-primary);
  font-size: 11px;
  font-weight: var(--weight-medium);
}

.detail-main {
  display: grid;
  gap: var(--space-12);
  min-width: 0;
}

.summary-strip {
  position: sticky;
  z-index: 1;
  top: 0;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-12);
  padding: 9px 12px;
  border: 1px solid var(--color-hairline);
  border-radius: var(--radius-card);
  background: rgba(255, 255, 255, 0.96);
  backdrop-filter: blur(4px);
}

.summary-item {
  display: inline-flex;
  align-items: baseline;
  gap: 5px;
  color: var(--color-ink);
  font-size: var(--text-date);
}

.summary-item > span {
  color: var(--color-ash-gray);
  font-size: 11px;
  font-weight: var(--weight-medium);
  letter-spacing: 0.4px;
  text-transform: uppercase;
}

.summary-item strong {
  font-weight: var(--weight-medium);
  overflow-wrap: anywhere;
}

.days-pill {
  padding: 2px 7px;
  border-radius: var(--radius-pill);
  background: var(--color-chip-gray);
  color: var(--color-ash-gray);
  font-family: var(--font-mono);
  font-size: 11px;
}

.days-pill.is-ok {
  background: var(--color-success-wash);
  color: var(--color-success);
}

.days-pill.is-alert {
  background: var(--color-warning-wash);
  color: var(--color-warning-strong);
}

.days-pill.is-overdue {
  background: var(--color-danger-wash);
  color: var(--color-danger-strong);
}

.detail-groups {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  align-items: start;
  gap: var(--space-12);
}

.detail-card {
  overflow: hidden;
  border: 1px solid var(--color-hairline);
  border-radius: var(--radius-card);
  background: var(--color-paper);
}

.detail-card header {
  display: flex;
  align-items: center;
  gap: 7px;
  padding: 8px 12px;
  border-bottom: 1px solid var(--color-hairline);
  background: var(--color-mist-panel);
}

.card-dot {
  width: 6px;
  height: 6px;
  flex: none;
  border-radius: 50%;
  background: var(--color-primary);
}

.tone-green .card-dot {
  background: var(--color-success);
}

.tone-amber .card-dot {
  background: var(--color-warning);
}

.tone-violet .card-dot {
  background: #7c3aed;
}

.detail-card h3 {
  color: var(--color-ink);
  font-size: var(--text-date);
  font-weight: var(--weight-medium);
  letter-spacing: 0.5px;
  text-transform: uppercase;
}

.detail-card dl {
  padding: 2px 12px 4px;
}

.detail-row {
  display: grid;
  grid-template-columns: minmax(90px, 40%) minmax(0, 1fr);
  gap: var(--space-8);
  padding: 6px 0;
  border-bottom: 1px solid var(--color-hairline);
}

.detail-row:last-child {
  border-bottom: 0;
}

.detail-row dt {
  color: var(--color-ash-gray);
  font-size: 12px;
}

.detail-row dd {
  color: var(--color-ink);
  font-size: 12px;
  overflow-wrap: anywhere;
}

@media (max-width: 860px) {
  .search-detail {
    grid-template-columns: 1fr;
  }

  .reports-rail,
  .summary-strip {
    position: static;
  }

  .report-list {
    max-height: 240px;
  }
}

@media (max-width: 640px) {
  .detail-groups {
    grid-template-columns: 1fr;
  }
}
</style>
