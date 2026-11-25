<script setup lang="ts">
import { useQuery, useQueryClient } from '@tanstack/vue-query';
import { computed, reactive, ref } from 'vue';
import { RouterLink, useRoute } from 'vue-router';

import type {
  AvailableTransition,
  Document,
  DocumentSectionCode,
  TransitionClaim,
  TransitionRequest,
} from '@aasb/contracts';

import { getCasefile } from '../api/casefiles';
import { ApiError } from '../api/client';
import { deleteDocument, downloadDocument, listDocuments, uploadDocument } from '../api/documents';
import { listAssignees, listBranches, listDocumentTypes } from '../api/reference';
import { applyTransition, availableTransitions } from '../api/transitions';
import AppDialog from '../components/AppDialog.vue';
import AppShell from '../components/AppShell.vue';
import CasefileEditDialog from '../components/CasefileEditDialog.vue';
import { actionLabel } from '../lib/actions';
import { useAuthStore } from '../stores/auth';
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

const MANAGEMENT_ROLES = new Set(['admin', 'super_admin', 'manager', 'branchmanager', 'branchclerk', 'clerk']);

/** V3 section rules: management for initial/final, adjuster for section 2, editor for section 3. */
function canUploadSection(section: DocumentSectionCode): boolean {
  if (!auth.hasPermission('document.upload')) return false;
  const roles = auth.user?.roles ?? [];
  const management = roles.some((role) => MANAGEMENT_ROLES.has(role));
  if (section === 'ADJUSTER') return management || roles.includes('adjuster');
  if (section === 'EDITED') return management || roles.includes('editor');
  return management;
}

const canDelete = computed(() => auth.hasPermission('document.delete'));

const uploadSection = ref<DocumentSectionCode | null>(null);
const uploadTypeId = ref<number | ''>('');
const uploadFile = ref<File | null>(null);
const uploading = ref(false);
const uploadError = ref<string | null>(null);

const deleteTarget = ref<Document | null>(null);
const deleting = ref(false);
const deleteError = ref<string | null>(null);

const { data: documentTypes, isPending: documentTypesPending } = useQuery({
  queryKey: ['reference', 'document-types'],
  queryFn: listDocumentTypes,
  enabled: computed(() => uploadSection.value !== null),
});

function sectionTitle(section: DocumentSectionCode): string {
  return DOCUMENT_SECTIONS.find((row) => row.code === section)?.title ?? section;
}

function openUpload(section: DocumentSectionCode): void {
  uploadSection.value = section;
  uploadTypeId.value = '';
  uploadFile.value = null;
  uploadError.value = null;
}

function closeUpload(): void {
  if (uploading.value) return;
  uploadSection.value = null;
  uploadFile.value = null;
  uploadError.value = null;
}

function onUploadFile(event: Event): void {
  const input = event.target as HTMLInputElement;
  uploadFile.value = input.files?.[0] ?? null;
  uploadError.value = null;
}

async function submitUpload(): Promise<void> {
  const section = uploadSection.value;
  const file = uploadFile.value;
  if (section === null || file === null) {
    uploadError.value = 'Choose a file to upload.';
    return;
  }
  if (file.size > 25 * 1024 * 1024) {
    uploadError.value = 'The file must be 25 MB or smaller.';
    return;
  }

  uploading.value = true;
  uploadError.value = null;
  try {
    await uploadDocument(id.value, {
      section_code: section,
      document_type_id: uploadTypeId.value === '' ? null : Number(uploadTypeId.value),
      file,
    });
    await queryClient.invalidateQueries({ queryKey: ['casefile', id.value, 'documents'] });
    await queryClient.invalidateQueries({ queryKey: ['casefile', id.value] });
    uploadSection.value = null;
    uploadFile.value = null;
  } catch (error) {
    uploadError.value = error instanceof ApiError || error instanceof Error ? error.message : 'Upload failed.';
  } finally {
    uploading.value = false;
  }
}

function askDelete(document: Document): void {
  deleteTarget.value = document;
  deleteError.value = null;
}

function closeDelete(): void {
  if (deleting.value) return;
  deleteTarget.value = null;
  deleteError.value = null;
}

async function confirmDelete(): Promise<void> {
  const target = deleteTarget.value;
  if (!target) return;

  deleting.value = true;
  deleteError.value = null;
  try {
    await deleteDocument(target.id);
    await queryClient.invalidateQueries({ queryKey: ['casefile', id.value, 'documents'] });
    await queryClient.invalidateQueries({ queryKey: ['casefile', id.value] });
    deleteTarget.value = null;
  } catch (error) {
    deleteError.value = error instanceof ApiError || error instanceof Error ? error.message : 'Delete failed.';
  } finally {
    deleting.value = false;
  }
}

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

/* ------------------------------------------------------------------------------------------------ actions */

const queryClient = useQueryClient();
const auth = useAuthStore();
const editing = ref(false);

/** V3 allowed editing at every active stage, for the roles that hold `casefile.update`. */
const canEdit = computed(() => {
  const record = detail.value;
  return (
    record !== undefined &&
    auth.hasPermission('casefile.update') &&
    record.phase !== 'CLOSED' &&
    record.phase !== 'CANCELLED'
  );
});

async function onEdited(): Promise<void> {
  const record = detail.value;
  editing.value = false;
  if (record) await queryClient.invalidateQueries({ queryKey: ['casefile', record.id] });
}

const { data: transitions } = useQuery({
  queryKey: computed(() => ['casefile', id.value, 'transitions']),
  queryFn: () => availableTransitions(id.value),
  enabled: computed(() => Number.isSafeInteger(id.value) && id.value > 0),
});

const chosen = ref<AvailableTransition | null>(null);
const comment = ref('');
const assigneeId = ref<number | ''>('');
const branchId = ref<number | ''>('');
const invoiceNo = ref('');
const invoiceTotal = ref('');
const invoiceNote = ref('');
const submitting = ref(false);
const submitError = ref<string | null>(null);

/** V3 captures these eight amounts in the Complete Investigation dialog. */
const CLAIM_FIELDS = [
  { key: 'mileage', label: 'Travelling / Mileage' },
  { key: 'additional', label: 'Additional' },
  { key: 'sd_stamps', label: 'SD & Stamps' },
  { key: 'medical_report', label: 'Medical Report' },
  { key: 'police_doc', label: 'Police Document' },
  { key: 'jpj_doc', label: 'JPJ Document' },
  { key: 'misc', label: 'Miscellaneous' },
  { key: 'typing', label: 'Typing' },
] as const;

type ClaimKey = (typeof CLAIM_FIELDS)[number]['key'];

const claim = reactive<Record<ClaimKey, string>>({
  mileage: '0.00',
  additional: '0.00',
  sd_stamps: '0.00',
  medical_report: '0.00',
  police_doc: '0.00',
  jpj_doc: '0.00',
  misc: '0.00',
  typing: '0.00',
});

const zeroConfirm = ref(false);
const claimValid = computed(() =>
  CLAIM_FIELDS.every((field) => /^\d+(\.\d{1,2})?$/.test(claim[field.key]) && Number(claim[field.key]) >= 0),
);
const claimAllZero = computed(() => CLAIM_FIELDS.every((field) => Number(claim[field.key]) === 0));

const needsAssignee = computed(() => chosen.value?.requires_assignee === true && chosen.value.assigns_role !== null);
const needsBranch = computed(() => chosen.value?.action === 'ASSIGN_BRANCH');

/** Adjusters and clerks are branch people; editors and managers are not branch-scoped in V3. */
const pickerBranchId = computed(() => {
  const role = chosen.value?.assigns_role;
  return role === 'ADJUSTER' || role === 'CLERK' ? (detail.value?.branch_id ?? null) : null;
});

const { data: assignees } = useQuery({
  queryKey: computed(() => ['assignees', chosen.value?.assigns_role ?? 'NONE', pickerBranchId.value ?? 'any']),
  queryFn: () => listAssignees(chosen.value?.assigns_role ?? 'ADJUSTER', pickerBranchId.value),
  enabled: needsAssignee,
});

const { data: branches } = useQuery({
  queryKey: ['branches'],
  queryFn: listBranches,
  enabled: needsBranch,
});

const canSubmit = computed(() => {
  const action = chosen.value;
  if (!action) return false;
  if (action.requires_comment && comment.value.trim().length === 0) return false;
  if (action.requires_assignee && assigneeId.value === '') return false;
  if (action.action === 'ASSIGN_BRANCH' && branchId.value === '') return false;
  if (action.action === 'INVOICE' && (invoiceNo.value.trim() === '' || invoiceTotal.value.trim() === '')) return false;
  if (action.action === 'COMPLETE_INVESTIGATION' && !claimValid.value) return false;
  return true;
});

function openAction(action: AvailableTransition): void {
  chosen.value = action;
  comment.value = '';
  assigneeId.value = '';
  branchId.value = detail.value?.branch_id ?? '';
  invoiceNo.value = '';
  invoiceTotal.value = '';
  invoiceNote.value = '';
  submitError.value = null;
  zeroConfirm.value = false;

  const existing = detail.value?.claim;
  for (const field of CLAIM_FIELDS) {
    claim[field.key] = existing?.[field.key] ?? '0.00';
  }
}

function closeAction(): void {
  if (submitting.value) return;
  chosen.value = null;
}

async function submitAction(): Promise<void> {
  const action = chosen.value;
  const record = detail.value;
  if (!action || !record) return;

  if (action.action === 'COMPLETE_INVESTIGATION') {
    if (!claimValid.value) {
      submitError.value = 'Enter a non-negative claim amount for every category (maximum 2 decimal places).';
      return;
    }
    if (claimAllZero.value && !zeroConfirm.value) {
      zeroConfirm.value = true;
      return;
    }
  }

  submitting.value = true;
  submitError.value = null;

  const request: TransitionRequest = { action: action.action, expected_version: record.row_version };
  if (action.requires_comment) request.comment = comment.value.trim();
  if (action.requires_assignee && assigneeId.value !== '') {
    request.assignee_user_id = Number(assigneeId.value);
  }
  if (action.action === 'ASSIGN_BRANCH' && branchId.value !== '') {
    request.branch_id = Number(branchId.value);
  }
  if (action.action === 'COMPLETE_INVESTIGATION') {
    const amounts: TransitionClaim = {
      mileage: Number(claim.mileage).toFixed(2),
      additional: Number(claim.additional).toFixed(2),
      sd_stamps: Number(claim.sd_stamps).toFixed(2),
      medical_report: Number(claim.medical_report).toFixed(2),
      police_doc: Number(claim.police_doc).toFixed(2),
      jpj_doc: Number(claim.jpj_doc).toFixed(2),
      misc: Number(claim.misc).toFixed(2),
      typing: Number(claim.typing).toFixed(2),
    };
    request.claim = amounts;
  }
  if (action.action === 'INVOICE') {
    request.invoice = {
      invoice_no: invoiceNo.value.trim(),
      invoice_total: invoiceTotal.value.trim(),
      ...(invoiceNote.value.trim() ? { invoice_fee_note: invoiceNote.value.trim() } : {}),
    };
  }

  try {
    await applyTransition(record.id, request, crypto.randomUUID());
    await queryClient.invalidateQueries({ queryKey: ['casefile', record.id] });
    await queryClient.invalidateQueries({ queryKey: ['casefiles'] });
    chosen.value = null;
  } catch (error) {
    submitError.value =
      error instanceof ApiError || error instanceof Error ? error.message : 'Could not apply the action.';
  } finally {
    submitting.value = false;
  }
}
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

      <div v-if="canEdit || (transitions && transitions.length > 0)" class="actions" aria-label="Workflow actions">
        <button v-if="canEdit" class="btn btn-secondary btn-sm" type="button" @click="editing = true">
          Edit casefile
        </button>
        <button
          v-for="transition in transitions"
          :key="transition.action"
          class="btn btn-secondary btn-sm"
          :class="{ 'is-danger': transition.action === 'CANCEL' }"
          type="button"
          @click="openAction(transition)"
        >
          {{ actionLabel(transition.action) }}
        </button>
      </div>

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
                <div class="doc-group-head">
                  <h3>{{ group.title }}</h3>
                  <button
                    v-if="canUploadSection(group.code)"
                    class="btn btn-secondary btn-xs"
                    type="button"
                    @click="openUpload(group.code)"
                  >
                    Upload
                  </button>
                </div>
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
                      <button v-if="canDelete" class="btn btn-secondary btn-xs" type="button" @click="askDelete(file)">
                        Delete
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

      <CasefileEditDialog v-if="editing" :casefile="detail" @close="editing = false" @saved="onEdited" />

      <AppDialog v-if="chosen" :title="actionLabel(chosen.action)" @close="closeAction">
        <p class="dialog-note">
          Moves the file to <strong>{{ chosen.to_phase }}</strong> / {{ chosen.to_state }}.
        </p>

        <label v-if="needsBranch" class="dialog-field">
          <span class="dialog-label">Branch</span>
          <select v-model="branchId" class="input">
            <option value="" disabled>Choose a branch</option>
            <option v-for="branch in branches ?? []" :key="branch.id" :value="branch.id">
              {{ branch.code }} — {{ branch.name }}
            </option>
          </select>
        </label>

        <label v-if="needsAssignee" class="dialog-field">
          <span class="dialog-label">{{
            chosen.assigns_role === 'BRANCH' ? 'Assign to' : `Assign ${chosen.assigns_role?.toLowerCase()} to`
          }}</span>
          <select v-model="assigneeId" class="input">
            <option value="" disabled>Choose a person</option>
            <option v-for="person in assignees ?? []" :key="person.id" :value="person.id">
              {{ person.username }} — {{ person.full_name }}
            </option>
          </select>
          <span v-if="assignees && assignees.length === 0" class="dialog-hint">
            No eligible people found{{ pickerBranchId ? ' in this branch' : '' }}.
          </span>
        </label>

        <label v-if="chosen.action === 'INVOICE'" class="dialog-field">
          <span class="dialog-label">Invoice number</span>
          <input v-model="invoiceNo" class="input" type="text" autocomplete="off" />
        </label>

        <label v-if="chosen.action === 'INVOICE'" class="dialog-field">
          <span class="dialog-label">Invoice total</span>
          <input v-model="invoiceTotal" class="input" type="text" inputmode="decimal" placeholder="1234.56" />
        </label>

        <label v-if="chosen.action === 'INVOICE'" class="dialog-field">
          <span class="dialog-label">Fee note (optional)</span>
          <textarea v-model="invoiceNote" class="input input-area" rows="2"></textarea>
        </label>

        <div v-if="chosen.action === 'COMPLETE_INVESTIGATION'" class="claim-block">
          <p class="dialog-note">Please enter your claim amounts (MYR). Use <strong>0.00</strong> if not applicable.</p>
          <div class="claim-grid">
            <label v-for="field in CLAIM_FIELDS" :key="field.key" class="dialog-field">
              <span class="dialog-label">{{ field.label }}</span>
              <input
                v-model="claim[field.key]"
                class="input"
                type="number"
                min="0"
                step="0.01"
                inputmode="decimal"
                @input="zeroConfirm = false"
              />
            </label>
          </div>
          <p v-if="zeroConfirm" class="claim-warning" role="alert">
            You are submitting <strong>0.00</strong> for every claim category. Press “Confirm 0.00” to proceed.
          </p>
        </div>

        <label v-if="chosen.requires_comment" class="dialog-field">
          <span class="dialog-label">
            {{ chosen.action === 'CANCEL' ? 'Reason for cancelling' : 'Remark' }}
          </span>
          <textarea v-model="comment" class="input input-area" rows="3" required></textarea>
        </label>

        <p v-if="submitError" class="dialog-error" role="alert">{{ submitError }}</p>

        <template #footer>
          <button class="btn btn-secondary btn-sm" type="button" :disabled="submitting" @click="closeAction">
            Cancel
          </button>
          <button
            class="btn btn-primary btn-sm"
            type="button"
            :disabled="submitting || !canSubmit"
            @click="submitAction"
          >
            {{ submitting ? 'Applying…' : zeroConfirm ? 'Confirm 0.00' : 'Apply' }}
          </button>
        </template>
      </AppDialog>

      <AppDialog v-if="uploadSection" title="Upload document" @close="closeUpload">
        <p class="dialog-note">Section: {{ uploadSection ? sectionTitle(uploadSection) : '' }}</p>
        <p class="dialog-note">PDF, Word, Excel, images, RTF or ZIP; maximum 25 MB.</p>

        <label class="dialog-field">
          <span class="dialog-label">Document type</span>
          <select v-model="uploadTypeId" class="input" :disabled="documentTypesPending">
            <option value="">Unknown</option>
            <option v-for="type in documentTypes ?? []" :key="type.id" :value="type.id">{{ type.name_en }}</option>
          </select>
        </label>

        <label class="dialog-field">
          <span class="dialog-label">File</span>
          <input
            class="input"
            type="file"
            accept=".pdf,.doc,.docm,.docx,.dot,.xls,.xlsx,.jpg,.jpeg,.jfif,.png,.bmp,.tif,.tiff,.gif,.rtf,.zip"
            @change="onUploadFile"
          />
        </label>

        <p v-if="uploadFile" class="dialog-hint">{{ uploadFile.name }} · {{ formatBytes(uploadFile.size) }}</p>
        <p v-if="uploadError" class="dialog-error" role="alert">{{ uploadError }}</p>

        <template #footer>
          <button class="btn btn-secondary btn-sm" type="button" :disabled="uploading" @click="closeUpload">
            Cancel
          </button>
          <button
            class="btn btn-primary btn-sm"
            type="button"
            :disabled="uploading || uploadFile === null"
            @click="submitUpload"
          >
            {{ uploading ? 'Uploading…' : 'Upload' }}
          </button>
        </template>
      </AppDialog>

      <AppDialog v-if="deleteTarget" title="Delete document" @close="closeDelete">
        <p class="dialog-note">
          Delete <strong>{{ deleteTarget.document_type_name ?? deleteTarget.original_name }}</strong>?
        </p>
        <p class="dialog-note">The metadata is hidden and the file is retained for audit.</p>
        <p v-if="deleteError" class="dialog-error" role="alert">{{ deleteError }}</p>

        <template #footer>
          <button class="btn btn-secondary btn-sm" type="button" :disabled="deleting" @click="closeDelete">
            Cancel
          </button>
          <button class="btn btn-primary btn-sm" type="button" :disabled="deleting" @click="confirmDelete">
            {{ deleting ? 'Deleting…' : 'Delete' }}
          </button>
        </template>
      </AppDialog>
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

.actions {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-8);
  margin-top: var(--space-16);
}

.actions .is-danger {
  color: var(--color-regression-tomato);
}

.dialog-note {
  margin: 0;
  color: var(--color-graphite);
  font-size: var(--text-ui);
}

.dialog-field {
  display: grid;
  gap: var(--space-6);
}

.dialog-label {
  color: var(--color-ash-gray);
  font-size: var(--text-label);
  letter-spacing: 0.5px;
  text-transform: uppercase;
}

.input-area {
  height: auto;
  min-height: 76px;
  padding: var(--space-10) var(--space-12);
  resize: vertical;
}

.dialog-error {
  margin: 0;
  color: var(--color-regression-tomato);
  font-size: var(--text-date);
}

.dialog-hint {
  color: var(--color-ash-gray);
  font-size: var(--text-date);
}

.claim-block {
  display: grid;
  gap: var(--space-12);
  padding-top: var(--space-12);
  border-top: 1px solid var(--color-hairline);
}

.claim-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: var(--space-12);
}

.claim-warning {
  margin: 0;
  color: var(--color-regression-tomato);
  font-size: var(--text-date);
}

.doc-group-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-12);
}

@media (max-width: 560px) {
  .claim-grid {
    grid-template-columns: 1fr;
  }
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
