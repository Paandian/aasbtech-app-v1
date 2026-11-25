<script setup lang="ts">
import { useQuery } from '@tanstack/vue-query';
import { computed, ref } from 'vue';
import { RouterLink, useRoute } from 'vue-router';

import type { Document } from '@aasb/contracts';

import { getCasefile } from '../api/casefiles';
import { ApiError } from '../api/client';
import { downloadDocument, listDocuments } from '../api/documents';
import AppShell from '../components/AppShell.vue';
import {
  formatBusinessDate,
  formatBytes,
  formatMoment,
  formatMoney,
  formatTimestamp,
  stageLabel,
  stageTone,
} from '../lib/format';

const route = useRoute();

const id = computed(() => {
  const raw = route.params['id'];
  return Number(Array.isArray(raw) ? raw[0] : raw);
});

const {
  data: detail,
  isPending,
  isError,
  error,
  refetch,
} = useQuery({
  queryKey: computed(() => ['casefile', id.value]),
  queryFn: () => getCasefile(id.value),
  enabled: computed(() => Number.isSafeInteger(id.value) && id.value > 0),
});

const errorMessage = computed(() => {
  const value = error.value;
  if (value instanceof ApiError && value.code === 'NOT_FOUND') {
    return 'This casefile does not exist, or it is outside your scope.';
  }
  return value instanceof Error ? value.message : 'Could not load this casefile.';
});

const claimRows = computed(() => {
  const claim = detail.value?.claim;
  if (!claim) return [];
  return [
    { label: 'Mileage', value: claim.mileage },
    { label: 'Additional', value: claim.additional },
    { label: 'SD & stamps', value: claim.sd_stamps },
    { label: 'Medical report', value: claim.medical_report },
    { label: 'Police documents', value: claim.police_doc },
    { label: 'JPJ documents', value: claim.jpj_doc },
    { label: 'Miscellaneous', value: claim.misc },
    { label: 'Typing', value: claim.typing },
  ];
});

const { data: files, isPending: filesPending } = useQuery({
  queryKey: computed(() => ['casefile', id.value, 'documents']),
  queryFn: () => listDocuments(id.value),
  enabled: computed(() => Number.isSafeInteger(id.value) && id.value > 0),
});

const DOCUMENT_SECTIONS = [
  { code: 'INITIAL', title: 'Initial Documents' },
  { code: 'ADJUSTER', title: 'Adjuster Report' },
  { code: 'EDITED', title: "Editor's Report" },
  { code: 'FINAL', title: 'Final Report' },
] as const;

/** Always the four V3 stages, in order, even when empty — users navigate by them. */
const documentGroups = computed(() =>
  DOCUMENT_SECTIONS.map((section) => ({
    code: section.code,
    title: section.title,
    files: (files.value ?? []).filter((file) => file.section_code === section.code),
  })),
);

const downloading = ref<number | null>(null);
const fileError = ref<{ id: number; message: string } | null>(null);

async function download(document: Document): Promise<void> {
  downloading.value = document.id;
  fileError.value = null;

  try {
    await downloadDocument(document);
  } catch (error) {
    const message =
      error instanceof ApiError && error.code === 'DOCUMENT_FILE_MISSING'
        ? 'The file is not available on this server; the metadata is retained.'
        : error instanceof Error
          ? error.message
          : 'Download failed.';
    fileError.value = { id: document.id, message };
  } finally {
    downloading.value = null;
  }
}

/** Assignments still open first, then most recent. */
const assignments = computed(() =>
  [...(detail.value?.assignments ?? [])].sort((a, b) => {
    if ((a.ended_at === null) !== (b.ended_at === null)) return a.ended_at === null ? -1 : 1;
    return b.assigned_at.localeCompare(a.assigned_at);
  }),
);
</script>

<template>
  <AppShell>
    <RouterLink class="back" :to="{ name: 'casefiles' }">← Casefiles</RouterLink>

    <div v-if="isPending" class="state">Loading casefile…</div>

    <div v-else-if="isError" class="state state-error" role="alert">
      <p>{{ errorMessage }}</p>
      <button class="btn btn-secondary btn-sm" type="button" @click="refetch()">Try again</button>
    </div>

    <template v-else-if="detail">
      <header class="head">
        <div>
          <p class="eyebrow mono">AASB Ref · {{ detail.reference }}</p>
          <h1>{{ detail.insured_name ?? 'Unnamed file' }}</h1>
          <p class="meta">
            <span class="stage" :class="`is-${stageTone(detail.legacy_stage)}`">{{
              stageLabel(detail.legacy_stage)
            }}</span>
            <span>{{ detail.branch?.name ?? 'No branch' }}</span>
            <span aria-hidden="true">·</span>
            <span>{{ detail.insurer?.name ?? 'No insurer' }}</span>
            <span aria-hidden="true">·</span>
            <span>Received {{ formatBusinessDate(detail.received_at) }}</span>
            <span v-if="detail.is_flagged" class="flag"
              >Flagged{{ detail.flag_reason ? `: ${detail.flag_reason}` : '' }}</span
            >
          </p>
        </div>
        <p class="quiet mono">Updated {{ formatTimestamp(detail.updated_at) }}</p>
      </header>

      <div class="layout">
        <div class="main">
          <section class="card">
            <h2>Loss and vehicle</h2>
            <dl class="facts">
              <div>
                <dt>Claim no</dt>
                <dd class="mono">{{ detail.claim_no ?? '—' }}</dd>
              </div>
              <div>
                <dt>Vehicle</dt>
                <dd>
                  {{ detail.vehicle_no?.toUpperCase() ?? '—'
                  }}<span v-if="detail.vehicle_model" class="quiet"> · {{ detail.vehicle_model }}</span>
                </dd>
              </div>
              <div>
                <dt>Date of loss</dt>
                <dd>
                  {{ formatBusinessDate(detail.date_of_loss)
                  }}<span v-if="detail.time_of_loss" class="quiet"> · {{ detail.time_of_loss }}</span>
                </dd>
              </div>
              <div>
                <dt>Place of loss</dt>
                <dd>
                  {{ detail.place_of_loss ?? '—'
                  }}<span v-if="detail.postcode" class="quiet"> · {{ detail.postcode }}</span>
                </dd>
              </div>
              <div>
                <dt>State / district</dt>
                <dd>
                  {{ detail.state?.name ?? '—' }}<span class="quiet"> · {{ detail.district?.name ?? '—' }}</span>
                </dd>
              </div>
              <div>
                <dt>Department</dt>
                <dd>
                  {{ detail.department?.name ?? '—'
                  }}<span class="quiet"> · {{ detail.file_classification?.name ?? '—' }}</span>
                </dd>
              </div>
            </dl>
          </section>

          <section class="card">
            <h2>Parties</h2>
            <dl class="facts">
              <div>
                <dt>Insured</dt>
                <dd>
                  {{ detail.insured_name ?? '—'
                  }}<span v-if="detail.insured_nric_on_file" class="quiet"> · NRIC on file</span>
                </dd>
              </div>
              <div>
                <dt>Insured contact</dt>
                <dd>
                  {{ detail.insured_phone ?? '—' }}<span class="quiet"> · {{ detail.insured_email ?? '—' }}</span>
                </dd>
              </div>
              <div>
                <dt>Driver</dt>
                <dd>
                  {{ detail.driver_name ?? '—'
                  }}<span v-if="detail.driver_nric_on_file" class="quiet"> · NRIC on file</span>
                </dd>
              </div>
              <div>
                <dt>Driver contact</dt>
                <dd>
                  {{ detail.driver_phone ?? '—' }}<span class="quiet"> · {{ detail.driver_email ?? '—' }}</span>
                </dd>
              </div>
              <div>
                <dt>Third party</dt>
                <dd>
                  {{ detail.third_party_name ?? '—' }}
                  <span v-if="detail.third_party_nric_on_file" class="quiet"> · NRIC on file</span>
                  <span v-if="detail.third_party_vehicle_no" class="quiet">
                    · {{ detail.third_party_vehicle_no?.toUpperCase() }}</span
                  >
                </dd>
              </div>
              <div>
                <dt>Handler</dt>
                <dd>{{ detail.handler?.name ?? '—' }}</dd>
              </div>
            </dl>
          </section>

          <section class="card">
            <h2>Policy and police</h2>
            <dl class="facts">
              <div>
                <dt>Policy no</dt>
                <dd class="mono">{{ detail.policy_no ?? '—' }}</dd>
              </div>
              <div>
                <dt>Cover</dt>
                <dd>{{ formatBusinessDate(detail.cover_from) }} – {{ formatBusinessDate(detail.cover_to) }}</dd>
              </div>
              <div>
                <dt>Police report</dt>
                <dd class="mono">{{ detail.police_report_no ?? '—' }}</dd>
              </div>
              <div>
                <dt>Report date</dt>
                <dd>{{ formatBusinessDate(detail.police_report_date) }}</dd>
              </div>
              <div>
                <dt>Solicitor</dt>
                <dd>
                  {{ detail.solicitor_name ?? '—' }}<span class="quiet"> · {{ detail.solicitor_phone ?? '—' }}</span>
                </dd>
              </div>
              <div>
                <dt>Counsel</dt>
                <dd>
                  {{ detail.counsel_name ?? '—' }}<span class="quiet"> · {{ detail.counsel_phone ?? '—' }}</span>
                </dd>
              </div>
            </dl>
            <p v-if="detail.insurer_comment" class="note">{{ detail.insurer_comment }}</p>
          </section>

          <section class="card">
            <h2>Invoice and closure</h2>
            <dl class="facts">
              <div>
                <dt>Invoice no</dt>
                <dd class="mono">{{ detail.invoice_no ?? '—' }}</dd>
              </div>
              <div>
                <dt>Invoice total</dt>
                <dd class="money">{{ formatMoney(detail.invoice_total) }}</dd>
              </div>
              <div>
                <dt>Invoiced</dt>
                <dd>{{ formatBusinessDate(detail.invoiced_at) }}</dd>
              </div>
              <div>
                <dt>Dispatched</dt>
                <dd>{{ formatBusinessDate(detail.dispatched_at) }}</dd>
              </div>
              <div>
                <dt>Closed</dt>
                <dd>{{ formatBusinessDate(detail.closed_at) }}</dd>
              </div>
              <div v-if="detail.cancelled_at">
                <dt>Cancelled</dt>
                <dd>
                  {{ formatBusinessDate(detail.cancelled_at)
                  }}<span v-if="detail.cancel_reason" class="quiet"> · {{ detail.cancel_reason }}</span>
                </dd>
              </div>
            </dl>
          </section>
        </div>

        <aside class="rail">
          <section class="card">
            <h2>Assignments</h2>
            <ol v-if="assignments.length > 0" class="timeline">
              <li v-for="assignment in assignments" :key="assignment.id">
                <span class="role">{{ assignment.role_type.toLowerCase() }}</span>
                <span class="who">{{ assignment.user_name }}</span>
                <span class="when mono">
                  {{ formatMoment(assignment.assigned_at) }}
                  <template v-if="assignment.ended_at">
                    → ended {{ assignment.end_reason?.toLowerCase() ?? '' }}</template
                  >
                  <template v-else> · active</template>
                </span>
              </li>
            </ol>
            <p v-else class="quiet">No assignments recorded.</p>
          </section>

          <section class="card">
            <h2>Investigation claim</h2>
            <template v-if="detail.claim">
              <dl class="facts tight">
                <div v-for="row in claimRows" :key="row.label">
                  <dt>{{ row.label }}</dt>
                  <dd class="money">{{ formatMoney(row.value) }}</dd>
                </div>
              </dl>
              <p class="total">
                <span>Total</span><span>{{ formatMoney(detail.claim.total) }}</span>
              </p>
            </template>
            <p v-else class="quiet">No claim captured yet.</p>
          </section>

          <section class="card">
            <h2>Documents</h2>
            <p v-if="filesPending" class="quiet">Loading documents…</p>
            <div v-else class="doc-groups">
              <section v-for="group in documentGroups" :key="group.code" class="doc-group">
                <h3>{{ group.title }}</h3>
                <p v-if="group.files.length === 0" class="quiet doc-empty">—</p>
                <ul v-else class="doc-list">
                  <li v-for="file in group.files" :key="file.id">
                    <span class="doc-name" :title="file.original_name">
                      {{ file.document_type_name ?? file.original_name }}
                    </span>
                    <span class="doc-meta">
                      <span class="mono">{{ formatBytes(file.size_bytes) }}</span>
                      <span class="quiet">{{ formatBusinessDate(file.uploaded_at.slice(0, 10)) }}</span>
                      <button
                        v-if="file.has_file"
                        class="btn btn-secondary btn-xs"
                        type="button"
                        :disabled="downloading === file.id"
                        @click="download(file)"
                      >
                        {{ downloading === file.id ? 'Downloading…' : 'Download' }}
                      </button>
                      <span
                        v-else
                        class="unavailable"
                        title="The V3 volume never held this file (accepted broken link)"
                      >
                        file unavailable
                      </span>
                    </span>
                    <p v-if="fileError?.id === file.id" class="doc-error">{{ fileError.message }}</p>
                  </li>
                </ul>
              </section>
            </div>
          </section>
        </aside>
      </div>
    </template>
  </AppShell>
</template>

<style scoped>
.back {
  display: inline-block;
  margin-bottom: var(--space-16);
  color: var(--color-graphite);
  font-size: var(--text-ui);
  text-decoration: none;
}

.back:hover {
  color: var(--color-ink);
}

.head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: var(--space-24);
}

.eyebrow {
  color: var(--color-ash-gray);
  font-size: var(--text-label);
  letter-spacing: 0.5px;
  text-transform: uppercase;
}

.head h1 {
  margin-top: var(--space-6);
  font-size: var(--text-heading);
}

.meta {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-8);
  margin-top: var(--space-10);
  color: var(--color-graphite);
  font-size: var(--text-ui);
}

.stage {
  display: inline-flex;
  align-items: center;
  height: 22px;
  padding: 0 8px;
  border-radius: var(--radius-pill);
  font-size: 11px;
  font-weight: var(--weight-medium);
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

.flag {
  color: var(--color-regression-tomato);
}

.layout {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 340px;
  align-items: start;
  gap: var(--space-16);
  margin-top: var(--space-24);
}

.main,
.rail {
  display: grid;
  gap: var(--space-16);
}

.card {
  padding: var(--space-16) var(--space-24) var(--space-24);
  border-radius: var(--radius-card);
  background: var(--color-paper);
  box-shadow: inset 0 0 0 1px rgba(0, 0, 0, 0.06);
}

.card h2 {
  padding-bottom: var(--space-10);
  border-bottom: 1px solid var(--color-hairline);
  font-size: var(--text-ui);
  font-weight: var(--weight-medium);
  letter-spacing: 0;
}

.facts {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: var(--space-12) var(--space-24);
  margin-top: var(--space-16);
}

.facts.tight {
  grid-template-columns: 1fr;
  gap: var(--space-8);
}

.facts div {
  min-width: 0;
}

.facts dt {
  color: var(--color-ash-gray);
  font-size: var(--text-label);
  letter-spacing: 0.5px;
  text-transform: uppercase;
}

.facts dd {
  margin: 3px 0 0;
  color: var(--color-ink);
  font-size: var(--text-ui);
  overflow-wrap: anywhere;
}

.quiet {
  color: var(--color-ash-gray);
}

.small {
  font-size: 11px;
}

.money {
  font-variant-numeric: tabular-nums;
}

.note {
  margin-top: var(--space-16);
  padding-top: var(--space-12);
  border-top: 1px solid var(--color-hairline);
  color: var(--color-graphite);
  font-size: var(--text-ui);
  white-space: pre-wrap;
}

.timeline {
  display: grid;
  gap: var(--space-12);
  margin-top: var(--space-16);
  padding: 0;
  list-style: none;
}

.timeline li {
  display: grid;
  gap: 2px;
  padding-bottom: var(--space-10);
  border-bottom: 1px solid var(--color-hairline);
}

.timeline li:last-child {
  border-bottom: 0;
  padding-bottom: 0;
}

.role {
  color: var(--color-ash-gray);
  font-size: var(--text-label);
  letter-spacing: 0.5px;
  text-transform: uppercase;
}

.who {
  font-size: var(--text-ui);
  font-weight: var(--weight-w450);
}

.when {
  color: var(--color-ash-gray);
  font-size: var(--text-date);
}

.total {
  display: flex;
  justify-content: space-between;
  margin-top: var(--space-12);
  padding-top: var(--space-10);
  border-top: 1px solid var(--color-hairline);
  font-size: var(--text-ui);
  font-weight: var(--weight-medium);
}

.sections {
  display: grid;
  gap: var(--space-8);
  margin-top: var(--space-16);
  padding: 0;
  list-style: none;
}

.doc-groups {
  display: grid;
  gap: var(--space-12);
  margin-top: var(--space-16);
}

.doc-group + .doc-group {
  padding-top: var(--space-12);
  border-top: 1px solid var(--color-hairline);
}

.doc-group h3 {
  color: var(--color-ash-gray);
  font-size: var(--text-label);
  font-weight: var(--weight-medium);
  letter-spacing: 0.5px;
  text-transform: uppercase;
}

.doc-empty {
  margin-top: var(--space-6);
}

.doc-list {
  display: grid;
  gap: var(--space-8);
  margin: var(--space-8) 0 0;
  padding: 0;
  list-style: none;
}

.doc-list li {
  display: grid;
  gap: 3px;
}

.doc-name {
  display: block;
  overflow: hidden;
  color: var(--color-ink);
  font-size: var(--text-ui);
  text-overflow: ellipsis;
  white-space: nowrap;
}

.doc-meta {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-8);
  color: var(--color-graphite);
  font-size: var(--text-date);
}

.sect {
  padding: 1px 6px;
  border-radius: var(--radius-pill);
  background: var(--color-chip-gray);
  color: var(--color-graphite);
  font-size: 10px;
  letter-spacing: 0.4px;
  text-transform: uppercase;
}

.unavailable {
  color: var(--color-regression-tomato);
}

.doc-error {
  color: var(--color-regression-tomato);
  font-size: var(--text-date);
}

.sections li {
  display: flex;
  justify-content: space-between;
  color: var(--color-graphite);
  font-size: var(--text-ui);
}

.state {
  padding: var(--space-40) var(--space-24);
  color: var(--color-graphite);
  text-align: center;
}

.state-error {
  color: var(--color-regression-tomato);
}

.state-error p {
  margin-bottom: var(--space-12);
}

.btn-sm {
  height: 30px;
  padding: 0 var(--space-12);
}

@media (max-width: 980px) {
  .layout {
    grid-template-columns: 1fr;
  }
}

@media (max-width: 640px) {
  .facts {
    grid-template-columns: 1fr;
  }

  .head {
    flex-direction: column;
  }
}
</style>
