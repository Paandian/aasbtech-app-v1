<script setup lang="ts">
import { FRAUD_STATUS_LABELS, PHASES } from '@aasb/contracts';
import { useQuery, useQueryClient } from '@tanstack/vue-query';
import { computed, reactive, ref } from 'vue';
import { RouterLink, useRoute } from 'vue-router';

import type {
  AvailableTransition,
  CasefileAssignment,
  CasefileComment,
  Document,
  DocumentSectionCode,
  FraudStatus,
  TransitionClaim,
  TransitionRequest,
} from '@aasb/contracts';

import { listActivity } from '../api/activity';
import {
  changeCasefileFraudStatus,
  downloadCasefileAcknowledgement,
  getCasefile,
  transferCasefile,
} from '../api/casefiles';
import { ApiError } from '../api/client';
import { createComment, deleteComment, listComments } from '../api/comments';
import { deleteDocument, downloadDocument, listDocuments, uploadDocument } from '../api/documents';
import { listAssignees, listBranches, listDocumentTypes } from '../api/reference';
import { applyTransition, availableTransitions } from '../api/transitions';
import ActivityFeed from '../components/ActivityFeed.vue';
import AppDialog from '../components/AppDialog.vue';
import AppShell from '../components/AppShell.vue';
import CasefileEditDialog from '../components/CasefileEditDialog.vue';
import NricReveal from '../components/NricReveal.vue';
import StagePill from '../components/StagePill.vue';
import WorkflowActionIcon from '../components/WorkflowActionIcon.vue';
import { useDismissableDetails } from '../composables/useDismissableDetails';
import { actionIcon, actionLabel, actionTone } from '../lib/actions';
import { useAuthStore } from '../stores/auth';
import { useToastStore } from '../stores/toast';
import {
  formatBusinessDate,
  formatBytes,
  formatMoment,
  formatMoney,
  formatTimestamp,
  normalizeMoneyInput,
  stageLabel,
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
  // A file outside the caller's branch is a clean 404, not a transient failure; do not retry it into a long spinner.
  retry: (failureCount, failure) => !(failure instanceof ApiError && failure.status === 404) && failureCount < 2,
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

const {
  data: comments,
  isPending: commentsPending,
  isError: commentsError,
} = useQuery({
  queryKey: computed(() => ['casefile', id.value, 'comments']),
  queryFn: () => listComments(id.value),
  enabled: computed(() => Number.isSafeInteger(id.value) && id.value > 0),
});

const activityOpen = ref(false);

const {
  data: recentActivity,
  isPending: activityPending,
  isError: activityError,
} = useQuery({
  queryKey: computed(() => ['casefile', id.value, 'activity']),
  queryFn: () => listActivity(id.value, 6),
  enabled: computed(() => Number.isSafeInteger(id.value) && id.value > 0),
});

const { data: allActivity, isPending: allActivityPending } = useQuery({
  queryKey: computed(() => ['casefile', id.value, 'activity', 'all']),
  queryFn: () => listActivity(id.value, 100),
  enabled: computed(() => activityOpen.value && Number.isSafeInteger(id.value) && id.value > 0),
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

const hasEditedReport = computed(() => (files.value ?? []).some((file) => file.section_code === 'EDITED'));

const downloading = ref<number | null>(null);
const downloadingAcknowledgement = ref(false);
const fileError = ref<{ id: number; message: string } | null>(null);

const canChangeFraud = computed(() => auth.hasPermission('casefile.fraud.flag'));
const fraudDialog = ref(false);
const fraudStatus = ref<FraudStatus>('GENUINE');
const fraudRemark = ref('');
const fraudSaving = ref(false);
const fraudError = ref<string | null>(null);
const fraudOptions = (Object.keys(FRAUD_STATUS_LABELS) as FraudStatus[]).map((value) => ({
  value,
  label: FRAUD_STATUS_LABELS[value],
}));

const fraudChipClass = computed(() => {
  switch (detail.value?.fraud_status) {
    case 'FRAUD':
      return 'is-fraud';
    case 'SUSPECTED_FRAUD':
      return 'is-suspected';
    default:
      return 'is-genuine';
  }
});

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
const uploadRemark = ref('');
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
  uploadRemark.value = '';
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

function onDropFile(event: DragEvent): void {
  uploadFile.value = event.dataTransfer?.files?.[0] ?? null;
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
      remark: uploadRemark.value.trim() || null,
      file,
    });
    await queryClient.invalidateQueries({ queryKey: ['casefile', id.value, 'documents'] });
    await queryClient.invalidateQueries({ queryKey: ['casefile', id.value] });
    uploadSection.value = null;
    uploadFile.value = null;
    uploadRemark.value = '';
    toast.push('Document uploaded.', 'success');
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
    toast.push('Document deleted.', 'success');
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

async function downloadAcknowledgement(): Promise<void> {
  const record = detail.value;
  if (!record || downloadingAcknowledgement.value) return;
  downloadingAcknowledgement.value = true;
  try {
    if (headMenu.value) headMenu.value.open = false;
    await downloadCasefileAcknowledgement(record.id);
  } catch (error) {
    toast.push(error instanceof Error ? error.message : 'Could not generate the acknowledgement letter.', 'error');
  } finally {
    downloadingAcknowledgement.value = false;
  }
}

function openFraudDialog(): void {
  if (!detail.value) return;
  if (headMenu.value) headMenu.value.open = false;
  fraudStatus.value = detail.value.fraud_status;
  fraudRemark.value = '';
  fraudError.value = null;
  fraudDialog.value = true;
}

function closeFraudDialog(): void {
  if (fraudSaving.value) return;
  fraudDialog.value = false;
}

async function saveFraudStatus(): Promise<void> {
  const record = detail.value;
  if (!record || fraudSaving.value) return;
  if (fraudRemark.value.trim().length === 0) {
    fraudError.value = 'A remark is required for a case-status change.';
    return;
  }

  fraudSaving.value = true;
  fraudError.value = null;
  try {
    await changeCasefileFraudStatus(record.id, {
      status: fraudStatus.value,
      remark: fraudRemark.value.trim(),
      expected_version: record.row_version,
    });
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['casefile', record.id] }),
      queryClient.invalidateQueries({ queryKey: ['casefiles'] }),
    ]);
    await refreshCommentsAndActivity();
    fraudDialog.value = false;
    toast.push(`Case status changed to ${FRAUD_STATUS_LABELS[fraudStatus.value]}.`, 'success');
  } catch (error) {
    fraudError.value = error instanceof Error ? error.message : 'Could not change the case status.';
  } finally {
    fraudSaving.value = false;
  }
}

/** Assignments still open first, then most recent. */
const assignments = computed(() =>
  [...(detail.value?.assignments ?? [])].sort((a, b) => {
    if ((a.ended_at === null) !== (b.ended_at === null)) return a.ended_at === null ? -1 : 1;
    return b.assigned_at.localeCompare(a.assigned_at);
  }),
);

/** The breadcrumb is the short numeric reference; the full AASB reference is the prominent line below it. */
const breadcrumbLabel = computed(() => (detail.value ? String(detail.value.id) : ''));

const documentCount = computed(() =>
  Object.values(detail.value?.document_counts ?? {}).reduce((total, count) => total + count, 0),
);

/** The eight live phases, with the current position and the V3 "New" label for intake. */
const stageSteps = computed(() => {
  const current = detail.value?.phase;
  const steps = PHASES.filter((phase) => phase.code !== 'CANCELLED');
  const currentIndex = steps.findIndex((phase) => phase.code === current);

  return steps.map((phase, index) => ({
    code: phase.code,
    label: phase.code === 'INTAKE' ? 'New' : phase.name_en,
    tone: phase.code === 'INTAKE' ? 'new' : phase.code.toLowerCase(),
    state: currentIndex < 0 ? 'todo' : index < currentIndex ? 'done' : index === currentIndex ? 'current' : 'todo',
  }));
});

const workflowCopy = computed(() => {
  switch (detail.value?.phase) {
    case 'INTAKE':
      return 'The file is new or waiting for branch acceptance.';
    case 'INVESTIGATION':
      return 'The adjuster is investigating. Complete the investigation to capture the claim.';
    case 'EDITING':
      return 'The report is with the editor. Complete editing to send it for approval.';
    case 'APPROVAL':
      return 'The edited report is waiting for approval.';
    case 'FORMATTING':
      return 'Approved and ready for a formatting clerk.';
    case 'INVOICING':
      return 'Finalised and ready to invoice.';
    case 'DISPATCH':
      return 'Invoiced. Dispatch the report and confirm receipt.';
    case 'CLOSED':
      return 'The file is closed. Its history stays in the archive.';
    case 'CANCELLED':
      return 'The file is cancelled. Its history stays in the archive.';
    default:
      return 'The file is in the workflow.';
  }
});

const coverLabel = computed(() => {
  const record = detail.value;
  if (!record || (!record.cover_from && !record.cover_to)) return '—';
  return `${formatBusinessDate(record.cover_from)} – ${formatBusinessDate(record.cover_to)}`;
});

const stateDistrict = computed(() => {
  const state = detail.value?.state?.name;
  const district = detail.value?.district?.name;
  if (state && district) return `${state} · ${district}`;
  return state ?? district ?? '—';
});

const handlerInitials = computed(() => {
  const name = detail.value?.handler?.name ?? '';
  return (
    name
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => part[0]?.toUpperCase() ?? '')
      .join('') || '—'
  );
});

const ROLE_LABELS: Record<string, string> = {
  BRANCH: 'Branch',
  ADJUSTER: 'Adjuster',
  EDITOR: 'Editor',
  CLERK: 'Clerk',
};

function roleLabel(role: string): string {
  return ROLE_LABELS[role] ?? role;
}

/** Fields the four core cards do not carry (third party, representation, invoice/closure). */
const additionalFacts = computed(() => {
  const record = detail.value;
  if (!record) return [];

  const rows: Array<{ label: string; value?: string; nric?: 'third_party' }> = [];
  const add = (label: string, value: string | null | undefined): void => {
    if (value) rows.push({ label, value });
  };

  add('Third party', record.third_party_name);
  if (record.third_party_name || record.third_party_nric_on_file) {
    rows.push({ label: 'Third-party NRIC', nric: 'third_party' });
  }
  add('Third-party phone', record.third_party_phone);
  add('Third-party email', record.third_party_email);
  const vehicle = [record.third_party_vehicle_no?.toUpperCase(), record.third_party_vehicle_model]
    .filter((part): part is string => Boolean(part))
    .join(' · ');
  add('Third-party vehicle', vehicle);
  add('Third-party solicitor', record.third_party_solicitor);
  add('Solicitor', record.solicitor_name);
  add('Solicitor phone', record.solicitor_phone);
  add('Solicitor email', record.solicitor_email);
  add('Counsel', record.counsel_name);
  add('Counsel phone', record.counsel_phone);
  add('Counsel email', record.counsel_email);
  add('Invoice no', record.invoice_no);
  add('Invoice total', record.invoice_total ? formatMoney(record.invoice_total) : null);
  add('Invoiced', record.invoiced_at ? formatBusinessDate(record.invoiced_at) : null);
  add('Dispatched', record.dispatched_at ? formatBusinessDate(record.dispatched_at) : null);
  add('Closed', record.closed_at ? formatBusinessDate(record.closed_at) : null);
  add('Cancelled', record.cancelled_at ? formatBusinessDate(record.cancelled_at) : null);
  add('Cancel reason', record.cancel_reason);
  add('Invoice note', record.invoice_fee_note);

  return rows;
});

/* ------------------------------------------------------------------------------------------------ actions */

const queryClient = useQueryClient();
const auth = useAuthStore();
const toast = useToastStore();
const editing = ref(false);
const assigning = ref(false);
const headMenu = ref<HTMLDetailsElement | null>(null);

useDismissableDetails(headMenu);

const canManageComments = computed(() => auth.hasPermission('casefile.update'));
const canViewAllActivity = computed(() => auth.hasPermission('admin.audit'));

const commentBody = ref('');
const commentSubmitting = ref(false);
const commentError = ref<string | null>(null);
const commentToDelete = ref<CasefileComment | null>(null);
const commentDeleting = ref(false);
const commentDeleteError = ref<string | null>(null);

async function refreshCommentsAndActivity(): Promise<void> {
  await queryClient.invalidateQueries({ queryKey: ['casefile', id.value, 'comments'] });
  await queryClient.invalidateQueries({ queryKey: ['casefile', id.value, 'activity'] });
}

async function submitComment(): Promise<void> {
  const body = commentBody.value.trim();
  if (!body || commentSubmitting.value) return;

  commentSubmitting.value = true;
  commentError.value = null;
  try {
    await createComment(id.value, body);
    commentBody.value = '';
    await refreshCommentsAndActivity();
    toast.push('Comment added.', 'success');
  } catch (error) {
    commentError.value =
      error instanceof ApiError || error instanceof Error ? error.message : 'Could not post the comment.';
  } finally {
    commentSubmitting.value = false;
  }
}

function askDeleteComment(comment: CasefileComment): void {
  commentToDelete.value = comment;
  commentDeleteError.value = null;
}

function closeDeleteComment(): void {
  if (commentDeleting.value) return;
  commentToDelete.value = null;
  commentDeleteError.value = null;
}

async function confirmDeleteComment(): Promise<void> {
  const target = commentToDelete.value;
  if (!target) return;

  commentDeleting.value = true;
  commentDeleteError.value = null;
  try {
    await deleteComment(id.value, target.id);
    await refreshCommentsAndActivity();
    commentToDelete.value = null;
    toast.push('Comment deleted.', 'success');
  } catch (error) {
    commentDeleteError.value =
      error instanceof ApiError || error instanceof Error ? error.message : 'Could not delete the comment.';
  } finally {
    commentDeleting.value = false;
  }
}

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

/** The hash link was a no-op when the URL already carried `#documents`; the button always opens and scrolls. */
function openDocuments(): void {
  const target = document.getElementById('documents');
  if (!target) return;
  if (target instanceof HTMLDetailsElement) target.open = true;
  target.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

async function onEdited(): Promise<void> {
  const record = detail.value;
  editing.value = false;
  if (record) await queryClient.invalidateQueries({ queryKey: ['casefile', record.id] });
  toast.push('Casefile details updated.', 'success');
}

async function onAssigned(): Promise<void> {
  const record = detail.value;
  assigning.value = false;
  if (!record) return;
  await Promise.all([
    queryClient.invalidateQueries({ queryKey: ['casefile', record.id] }),
    queryClient.invalidateQueries({ queryKey: ['casefile', record.id, 'transitions'] }),
    queryClient.invalidateQueries({ queryKey: ['casefiles'] }),
  ]);
  toast.push(`Casefile sent to ${detail.value?.branch?.name ?? 'the branch'}.`, 'success');
}

const { data: transitions } = useQuery({
  queryKey: computed(() => ['casefile', id.value, 'transitions']),
  queryFn: () => availableTransitions(id.value),
  enabled: computed(() => Number.isSafeInteger(id.value) && id.value > 0),
});

/** The workflow card shows every forward action; cancelling lives in the danger zone at the bottom. */
const workflowTransitions = computed(() =>
  (transitions.value ?? []).filter((transition) => transition.action !== 'CANCEL'),
);
const cancelTransition = computed(
  () => (transitions.value ?? []).find((transition) => transition.action === 'CANCEL') ?? null,
);

const canTransfer = computed(() => auth.hasPermission('casefile.transfer'));
const transferTarget = ref<CasefileAssignment | null>(null);
const transferUser = ref<number | ''>('');
const transferComment = ref('');
const transferError = ref('');
const transferring = ref(false);

const transferRole = computed<'ADJUSTER' | 'CLERK'>(() =>
  transferTarget.value?.role_type === 'CLERK' ? 'CLERK' : 'ADJUSTER',
);

const { data: transferAssignees, isPending: transferAssigneesPending } = useQuery({
  queryKey: computed(() => ['assignees', transferRole.value, detail.value?.branch_id ?? 'any', 'transfer']),
  queryFn: () => listAssignees(transferRole.value, detail.value?.branch_id ?? null),
  enabled: computed(() => transferTarget.value !== null),
});

function canTransferAssignment(assignment: CasefileAssignment): boolean {
  const phase = detail.value?.phase;
  return (
    canTransfer.value &&
    phase !== 'CLOSED' &&
    phase !== 'CANCELLED' &&
    assignment.ended_at === null &&
    ['ADJUSTER', 'CLERK'].includes(assignment.role_type)
  );
}

function openTransfer(assignment: CasefileAssignment): void {
  transferTarget.value = assignment;
  transferUser.value = '';
  transferComment.value = '';
  transferError.value = '';
}

function closeTransfer(): void {
  if (transferring.value) return;
  transferTarget.value = null;
}

async function submitTransfer(): Promise<void> {
  const target = transferTarget.value;
  const record = detail.value;
  if (!target || !record) return;
  if (transferUser.value === '') {
    transferError.value = 'Choose the person taking over.';
    return;
  }

  transferring.value = true;
  transferError.value = '';
  const nextName =
    transferAssignees.value?.find((person) => person.id === Number(transferUser.value))?.full_name ?? 'the new person';
  try {
    await transferCasefile(record.id, {
      role: target.role_type as 'ADJUSTER' | 'CLERK',
      assignee_user_id: Number(transferUser.value),
      expected_version: record.row_version,
      ...(transferComment.value.trim() ? { comment: transferComment.value.trim() } : {}),
    });
    transferTarget.value = null;
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['casefile', record.id] }),
      queryClient.invalidateQueries({ queryKey: ['casefile', record.id, 'activity'] }),
      queryClient.invalidateQueries({ queryKey: ['casefile', record.id, 'transitions'] }),
      queryClient.invalidateQueries({ queryKey: ['casefiles'] }),
    ]);
    toast.push(`${target.role_type === 'CLERK' ? 'Clerk' : 'Adjuster'} transferred to ${nextName}.`, 'success');
  } catch (caught) {
    transferError.value =
      caught instanceof ApiError || caught instanceof Error ? caught.message : 'Could not transfer the assignment.';
  } finally {
    transferring.value = false;
  }
}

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
const claimChecked = ref(false);
const uploadConfirmed = ref(false);
const claimValid = computed(() =>
  CLAIM_FIELDS.every((field) => /^\d+(\.\d{1,2})?$/.test(claim[field.key]) && Number(claim[field.key]) >= 0),
);
const claimAllZero = computed(() => CLAIM_FIELDS.every((field) => Number(claim[field.key]) === 0));

const needsAssignee = computed(() => chosen.value?.requires_assignee === true && chosen.value.assigns_role !== null);
const needsBranch = computed(() => chosen.value?.action === 'ASSIGN_BRANCH');

/** Adjusters, clerks and editors inherit the file branch: branch managers may act as editors. */
const pickerBranchId = computed(() => {
  const role = chosen.value?.assigns_role;
  return role === 'ADJUSTER' || role === 'CLERK' || role === 'EDITOR' ? (detail.value?.branch_id ?? null) : null;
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
  if (action.action === 'INVOICE' && invoiceNo.value.trim() === '') return false;
  if (action.action === 'INVOICE' && normalizeMoneyInput(invoiceTotal.value) === null) return false;
  if (action.action === 'COMPLETE_INVESTIGATION' && !claimValid.value) return false;
  if (action.action === 'COMPLETE_INVESTIGATION' && !claimChecked.value) return false;
  if (action.action === 'COMPLETE_EDITING' && (!uploadConfirmed.value || !hasEditedReport.value)) return false;
  return true;
});

function openAction(action: AvailableTransition): void {
  // Branch assignment is a record handoff, not a person assignment: use the full edit dialog.
  if (action.action === 'ASSIGN_BRANCH') {
    assigning.value = true;
    return;
  }

  chosen.value = action;
  comment.value = '';
  assigneeId.value = '';
  branchId.value = detail.value?.branch_id ?? '';
  invoiceNo.value = '';
  invoiceTotal.value = '';
  invoiceNote.value = '';
  submitError.value = null;
  zeroConfirm.value = false;
  claimChecked.value = false;
  uploadConfirmed.value = false;

  const existing = detail.value?.claim;
  for (const field of CLAIM_FIELDS) {
    claim[field.key] = existing?.[field.key] ?? '0.00';
  }
}

function closeAction(): void {
  if (submitting.value) return;
  chosen.value = null;
}

/** Close the transition and jump straight to the Editor's Report upload. */
function uploadEditedReport(): void {
  chosen.value = null;
  openUpload('EDITED');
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
    const invoiceTotalValue = normalizeMoneyInput(invoiceTotal.value);
    if (invoiceTotalValue === null) {
      submitError.value = 'Enter a valid invoice total with at most two decimals.';
      return;
    }
    request.invoice = {
      invoice_no: invoiceNo.value.trim(),
      invoice_total: invoiceTotalValue,
      ...(invoiceNote.value.trim() ? { invoice_fee_note: invoiceNote.value.trim() } : {}),
    };
  }

  try {
    await applyTransition(record.id, request, crypto.randomUUID());
    await queryClient.invalidateQueries({ queryKey: ['casefile', record.id] });
    await queryClient.invalidateQueries({ queryKey: ['casefiles'] });
    chosen.value = null;
    toast.push(
      action.action === 'CANCEL' ? 'Casefile cancelled.' : `${actionLabel(action.action)} recorded.`,
      'success',
    );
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
    <nav class="breadcrumb" aria-label="Breadcrumb">
      <RouterLink :to="{ name: 'casefiles' }">Casefiles</RouterLink>
      <template v-if="breadcrumbLabel"
        ><span class="sep">/</span><span class="mono">{{ breadcrumbLabel }}</span></template
      >
    </nav>

    <div v-if="isPending" class="state">Loading casefile…</div>

    <div v-else-if="isError" class="state state-error" role="alert">
      <p>{{ errorMessage }}</p>
      <button class="btn btn-secondary btn-sm" type="button" @click="refetch()">Try again</button>
    </div>

    <template v-else-if="detail">
      <header class="page-head">
        <div>
          <div class="stage-line">
            <StagePill :code="detail.legacy_stage" />
            <span
              class="pill fraud-pill"
              :class="fraudChipClass"
              :title="
                detail.flag_reason ? `${detail.fraud_status_label}: ${detail.flag_reason}` : detail.fraud_status_label
              "
            >
              <svg class="fraud-shield" viewBox="0 0 24 24" aria-hidden="true">
                <path d="M12 3 20 6v5c0 5-3.4 8.4-8 10-4.6-1.6-8-5-8-10V6z" />
              </svg>
              {{ detail.fraud_status_label }}
            </span>
          </div>
          <p class="case-reference">{{ detail.reference }}</p>
          <h1 class="page-title">
            {{ detail.insured_name ?? 'Unnamed file' }}
            <span v-if="detail.vehicle_no" class="quiet">· {{ detail.vehicle_no.toUpperCase() }}</span>
          </h1>
          <p class="page-subtitle">
            {{ detail.department?.name ?? 'No department' }} /
            {{ detail.file_classification?.name ?? 'No classification' }} ·
            {{ detail.insurer?.name ?? 'No insurer' }}
          </p>
        </div>

        <details ref="headMenu" class="menu head-menu">
          <summary class="icon-btn" aria-label="More file actions">
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <circle cx="5" cy="12" r="1.2" />
              <circle cx="12" cy="12" r="1.2" />
              <circle cx="19" cy="12" r="1.2" />
            </svg>
          </summary>
          <div class="menu-panel">
            <button
              class="menu-item"
              type="button"
              :disabled="downloadingAcknowledgement"
              @click="downloadAcknowledgement"
            >
              {{ downloadingAcknowledgement ? 'Preparing letter…' : 'Acknowledgement letter' }}
            </button>
            <button v-if="canEdit" class="menu-item" type="button" @click="editing = true">Edit details</button>
            <button v-if="canChangeFraud" class="menu-item" type="button" @click="openFraudDialog">
              Change case status
            </button>
            <button
              v-if="cancelTransition"
              class="menu-item danger"
              type="button"
              @click="openAction(cancelTransition)"
            >
              Cancel casefile
            </button>
          </div>
        </details>
      </header>

      <section class="case-ribbon" aria-label="Case summary">
        <div class="ribbon-items">
          <div class="ribbon-item">
            <span class="ribbon-icon">
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <path d="M4 21V5l8-2v18M12 8h8v13M8 8h.01M8 12h.01M8 16h.01M16 12h.01M16 16h.01" />
              </svg>
            </span>
            <span class="ribbon-copy"
              ><span class="ribbon-label">Branch</span
              ><span class="ribbon-value">{{ detail.branch?.name ?? '—' }}</span></span
            >
          </div>
          <div class="ribbon-item">
            <span class="ribbon-avatar">{{ handlerInitials }}</span>
            <span class="ribbon-copy"
              ><span class="ribbon-label">Handler</span
              ><span class="ribbon-value">{{ detail.handler?.name ?? '—' }}</span></span
            >
          </div>
          <div class="ribbon-item">
            <span class="ribbon-icon">
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <rect x="4" y="5" width="16" height="15" rx="2" />
                <path d="M8 3v4m8-4v4M4 10h16" />
              </svg>
            </span>
            <span class="ribbon-copy"
              ><span class="ribbon-label">Received</span
              ><span class="ribbon-value">{{ formatBusinessDate(detail.received_at) }}</span></span
            >
          </div>
          <div class="ribbon-item">
            <span class="ribbon-icon green">
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <path d="M12 21s7-6.1 7-11a7 7 0 1 0-14 0c0 4.9 7 11 7 11Z" />
                <circle cx="12" cy="10" r="2" />
              </svg>
            </span>
            <span class="ribbon-copy"
              ><span class="ribbon-label">Loss</span
              ><span class="ribbon-value"
                >{{ formatBusinessDate(detail.date_of_loss) }} · {{ detail.place_of_loss ?? '—' }}</span
              ></span
            >
          </div>
          <div class="ribbon-item">
            <span class="ribbon-icon">
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <path d="M6 3h8l4 4v14H6z" />
                <path d="M14 3v5h5" />
              </svg>
            </span>
            <span class="ribbon-copy"
              ><span class="ribbon-label">Documents</span
              ><span class="ribbon-value">{{ documentCount }} file{{ documentCount === 1 ? '' : 's' }}</span></span
            >
          </div>
        </div>
        <button class="btn btn-secondary btn-sm" type="button" @click="openDocuments">Open documents</button>
      </section>

      <section class="stage-panel" aria-label="Case progression">
        <div class="stage-panel-head">
          <span class="label">Case progression</span>
          <StagePill :code="detail.legacy_stage" />
        </div>
        <ol v-if="detail.phase !== 'CANCELLED'" class="stage-track">
          <li
            v-for="step in stageSteps"
            :key="step.code"
            class="stage-step"
            :class="{
              'is-done': step.state === 'done',
              'is-current': step.state === 'current',
              'is-closed': step.code === 'CLOSED',
            }"
            :data-stage="step.tone"
          >
            <span class="stage-dot"></span><span class="stage-name">{{ step.label }}</span>
          </li>
        </ol>
        <p v-else class="stage-cancelled">
          This file was cancelled{{ detail.cancel_reason ? `: ${detail.cancel_reason}` : '' }}.
        </p>
      </section>

      <div class="layout">
        <div class="main">
          <section class="workflow" aria-labelledby="workflow-title">
            <div class="workflow-top">
              <div>
                <span class="label">Workflow</span>
                <h2 id="workflow-title">{{ stageLabel(detail.legacy_stage) }}</h2>
                <p class="workflow-copy">{{ workflowCopy }}</p>
              </div>
              <StagePill :code="detail.legacy_stage" />
            </div>
            <div v-if="workflowTransitions.length > 0" class="workflow-actions">
              <button
                v-for="transition in workflowTransitions"
                :key="transition.action"
                class="workflow-action"
                :class="`tone-${actionTone(transition.action)}`"
                type="button"
                @click="openAction(transition)"
              >
                <WorkflowActionIcon :name="actionIcon(transition.action)" />
                <span>{{ actionLabel(transition.action) }}</span>
              </button>
              <span class="workflow-note">Updated {{ formatTimestamp(detail.updated_at) }}</span>
            </div>
            <div class="workflow-foot">
              <span
                >{{ assignments.length }} assignment{{ assignments.length === 1 ? '' : 's' }} ·
                {{ detail.claim ? 'Claim captured' : 'No claim captured' }}</span
              >
            </div>
          </section>

          <div class="case-details">
            <details class="card card--tinted card--collapsible" open>
              <summary class="card-head">
                <span class="card-head-title">
                  <span class="card-icon">
                    <svg viewBox="0 0 24 24" aria-hidden="true">
                      <rect x="3" y="7" width="18" height="13" rx="2" />
                      <path d="M9 7V5h6v2M3 12h18" />
                    </svg>
                  </span>
                  <h2>Case Information</h2>
                </span>
                <span class="card-head-right">
                  <button v-if="canEdit" class="btn btn-edit btn-sm" type="button" @click.stop.prevent="editing = true">
                    <svg class="edit-icon" viewBox="0 0 24 24" aria-hidden="true">
                      <path d="M4 20h4l10.5-10.5a2.1 2.1 0 0 0-3-3L5 17v3Z" />
                      <path d="m14.5 5.5 3 3" />
                    </svg>
                    Edit details
                  </button>
                  <svg class="collapse-caret" viewBox="0 0 24 24" aria-hidden="true">
                    <path d="m6 9 6 6 6-6" />
                  </svg>
                </span>
              </summary>
              <div class="facts">
                <div class="fact">
                  <dt>File reference</dt>
                  <dd class="mono">{{ detail.reference }}</dd>
                </div>
                <div class="fact">
                  <dt>Department</dt>
                  <dd>{{ detail.department?.name ?? '—' }}</dd>
                </div>
                <div class="fact">
                  <dt>Classification</dt>
                  <dd>{{ detail.file_classification?.name ?? '—' }}</dd>
                </div>
                <div class="fact">
                  <dt>Claim number</dt>
                  <dd>{{ detail.claim_no ?? '—' }}</dd>
                </div>
                <div class="fact">
                  <dt>Branch</dt>
                  <dd>{{ detail.branch?.name ?? '—' }}</dd>
                </div>
                <div class="fact">
                  <dt>Received</dt>
                  <dd>{{ formatBusinessDate(detail.received_at) }}</dd>
                </div>
                <div class="fact">
                  <dt>Date of loss</dt>
                  <dd>{{ formatBusinessDate(detail.date_of_loss) }}</dd>
                </div>
                <div class="fact">
                  <dt>Time of loss</dt>
                  <dd>{{ detail.time_of_loss ?? '—' }}</dd>
                </div>
                <div class="fact">
                  <dt>Place of loss</dt>
                  <dd>{{ detail.place_of_loss ?? '—' }}</dd>
                </div>
                <div class="fact">
                  <dt>Postcode</dt>
                  <dd>{{ detail.postcode ?? '—' }}</dd>
                </div>
                <div class="fact">
                  <dt>State / district</dt>
                  <dd>{{ stateDistrict }}</dd>
                </div>
                <div v-if="detail.reference_no" class="fact">
                  <dt>Legacy reference</dt>
                  <dd class="mono">{{ detail.reference_no }}</dd>
                </div>
                <div v-if="detail.is_flagged && detail.flag_reason" class="fact fact--wide">
                  <dt>Status remark</dt>
                  <dd>{{ detail.flag_reason }}</dd>
                </div>
              </div>
            </details>

            <details class="card card--tinted card--collapsible">
              <summary class="card-head">
                <span class="card-head-title">
                  <span class="card-icon">
                    <svg viewBox="0 0 24 24" aria-hidden="true">
                      <circle cx="12" cy="8" r="3.5" />
                      <path d="M5 20c0-3.6 3.1-6 7-6s7 2.4 7 6" />
                    </svg>
                  </span>
                  <h2>Insured Details</h2>
                </span>
                <span class="card-head-right">
                  <svg class="collapse-caret" viewBox="0 0 24 24" aria-hidden="true">
                    <path d="m6 9 6 6 6-6" />
                  </svg>
                </span>
              </summary>
              <div class="facts">
                <div class="fact">
                  <dt>Insured</dt>
                  <dd>{{ detail.insured_name ?? '—' }}</dd>
                </div>
                <div class="fact">
                  <dt>NRIC</dt>
                  <dd>
                    <NricReveal
                      :casefile-id="detail.id"
                      field="insured"
                      label="Insured"
                      :on-file="detail.insured_nric_on_file"
                    />
                  </dd>
                </div>
                <div class="fact">
                  <dt>Phone</dt>
                  <dd>{{ detail.insured_phone ?? '—' }}</dd>
                </div>
                <div class="fact">
                  <dt>Email</dt>
                  <dd>{{ detail.insured_email ?? '—' }}</dd>
                </div>
                <div class="fact">
                  <dt>Vehicle</dt>
                  <dd class="mono">{{ detail.vehicle_no?.toUpperCase() ?? '—' }}</dd>
                </div>
                <div class="fact">
                  <dt>Vehicle model</dt>
                  <dd>{{ detail.vehicle_model ?? '—' }}</dd>
                </div>
              </div>
            </details>

            <details class="card card--tinted card--collapsible">
              <summary class="card-head">
                <span class="card-head-title">
                  <span class="card-icon">
                    <svg viewBox="0 0 24 24" aria-hidden="true">
                      <path d="M5 16h14M6.5 16 8 10.5h8L17.5 16" />
                      <circle cx="8" cy="18" r="1.6" />
                      <circle cx="16" cy="18" r="1.6" />
                    </svg>
                  </span>
                  <h2>Insured Driver Details</h2>
                </span>
                <span class="card-head-right">
                  <svg class="collapse-caret" viewBox="0 0 24 24" aria-hidden="true">
                    <path d="m6 9 6 6 6-6" />
                  </svg>
                </span>
              </summary>
              <div class="facts">
                <div class="fact">
                  <dt>Driver</dt>
                  <dd>{{ detail.driver_name ?? '—' }}</dd>
                </div>
                <div class="fact">
                  <dt>NRIC</dt>
                  <dd>
                    <NricReveal
                      :casefile-id="detail.id"
                      field="driver"
                      label="Driver"
                      :on-file="detail.driver_nric_on_file"
                    />
                  </dd>
                </div>
                <div class="fact">
                  <dt>Phone</dt>
                  <dd>{{ detail.driver_phone ?? '—' }}</dd>
                </div>
                <div class="fact">
                  <dt>Email</dt>
                  <dd>{{ detail.driver_email ?? '—' }}</dd>
                </div>
                <div class="fact">
                  <dt>Police report no.</dt>
                  <dd class="mono">{{ detail.police_report_no ?? '—' }}</dd>
                </div>
                <div class="fact">
                  <dt>Report date</dt>
                  <dd>{{ formatBusinessDate(detail.police_report_date) }}</dd>
                </div>
              </div>
            </details>

            <details class="card card--tinted card--collapsible">
              <summary class="card-head">
                <span class="card-head-title">
                  <span class="card-icon">
                    <svg viewBox="0 0 24 24" aria-hidden="true">
                      <path d="M12 3l7 3v5c0 4.4-3 8-7 10-4-2-7-5.6-7-10V6l7-3Z" />
                    </svg>
                  </span>
                  <h2>Insurer Details</h2>
                </span>
                <span class="card-head-right">
                  <svg class="collapse-caret" viewBox="0 0 24 24" aria-hidden="true">
                    <path d="m6 9 6 6 6-6" />
                  </svg>
                </span>
              </summary>
              <div class="facts">
                <div class="fact">
                  <dt>Insurer</dt>
                  <dd>{{ detail.insurer?.name ?? '—' }}</dd>
                </div>
                <div class="fact">
                  <dt>Claim handler</dt>
                  <dd>{{ detail.handler?.name ?? '—' }}</dd>
                </div>
                <div class="fact">
                  <dt>Policy number</dt>
                  <dd class="mono">{{ detail.policy_no ?? '—' }}</dd>
                </div>
                <div class="fact">
                  <dt>Assigned by insurer</dt>
                  <dd>{{ formatBusinessDate(detail.insurer_assigned_at) }}</dd>
                </div>
                <div class="fact">
                  <dt>Cover</dt>
                  <dd>{{ coverLabel }}</dd>
                </div>
                <div v-if="detail.insurer_comment" class="fact fact--wide">
                  <dt>Insurer comment</dt>
                  <dd>{{ detail.insurer_comment }}</dd>
                </div>
              </div>
            </details>
          </div>

          <details class="card card--tinted card--collapsible">
            <summary class="card-head">
              <span class="card-head-title">
                <span class="card-icon">
                  <svg viewBox="0 0 24 24" aria-hidden="true">
                    <path d="M5 5h14v11H9l-4 4v-4H5z" />
                  </svg>
                </span>
                <h2>Comments</h2>
              </span>
              <span class="card-head-right">
                <span class="pill pill-info"
                  >{{ comments?.length ?? 0 }} comment{{ (comments?.length ?? 0) === 1 ? '' : 's' }}</span
                >
                <svg class="collapse-caret" viewBox="0 0 24 24" aria-hidden="true">
                  <path d="m6 9 6 6 6-6" />
                </svg>
              </span>
            </summary>

            <p v-if="commentsPending" class="doc-empty">Loading comments…</p>
            <p v-else-if="commentsError" class="doc-empty">Could not load comments.</p>
            <p v-else-if="!comments || comments.length === 0" class="doc-empty">No comments yet.</p>
            <ol v-else class="comment-thread">
              <li v-for="comment in comments" :key="comment.id" class="comment">
                <div class="comment-meta">
                  <span class="comment-author">{{ comment.user_name }}</span>
                  <time>{{ formatTimestamp(comment.created_at) }}</time>
                  <button
                    v-if="canManageComments"
                    class="link-danger comment-delete"
                    type="button"
                    @click="askDeleteComment(comment)"
                  >
                    Delete
                  </button>
                </div>
                <p class="comment-body">{{ comment.body }}</p>
              </li>
            </ol>

            <form class="comment-compose" @submit.prevent="submitComment">
              <label class="field">
                <span class="field-label">Add a comment</span>
                <textarea
                  v-model="commentBody"
                  class="input comment-input"
                  rows="2"
                  maxlength="2000"
                  placeholder="Write a note for this file…"
                ></textarea>
              </label>
              <div class="comment-compose-foot">
                <span class="comment-hint">{{ commentBody.length }}/2000</span>
                <button
                  class="btn btn-primary btn-sm"
                  type="submit"
                  :disabled="commentSubmitting || commentBody.trim().length === 0"
                >
                  {{ commentSubmitting ? 'Posting…' : 'Add comment' }}
                </button>
              </div>
              <p v-if="commentError" class="dialog-error" role="alert">{{ commentError }}</p>
            </form>
          </details>

          <details v-if="additionalFacts.length > 0" class="card card--tinted card--collapsible" open>
            <summary class="card-head">
              <span class="card-head-title">
                <span class="card-icon">
                  <svg viewBox="0 0 24 24" aria-hidden="true">
                    <path d="M6 3h8l4 4v14H6z" />
                    <path d="M14 3v5h5" />
                  </svg>
                </span>
                <h2>Additional details</h2>
              </span>
              <span class="card-head-right">
                <svg class="collapse-caret" viewBox="0 0 24 24" aria-hidden="true">
                  <path d="m6 9 6 6 6-6" />
                </svg>
              </span>
            </summary>
            <div class="facts">
              <div v-for="row in additionalFacts" :key="row.label" class="fact">
                <dt>{{ row.label }}</dt>
                <dd v-if="row.nric">
                  <NricReveal
                    :casefile-id="detail.id"
                    :field="row.nric"
                    label="Third party"
                    :on-file="detail.third_party_nric_on_file"
                  />
                </dd>
                <dd v-else>{{ row.value }}</dd>
              </div>
            </div>
          </details>

          <details id="documents" class="card card--tinted card--green card--collapsible">
            <summary class="card-head">
              <span class="card-head-title">
                <span class="card-icon">
                  <svg viewBox="0 0 24 24" aria-hidden="true">
                    <path d="M6 3h8l4 4v14H6z" />
                    <path d="M14 3v5h5" />
                  </svg>
                </span>
                <h2>Documents</h2>
              </span>
              <span class="card-head-right">
                <span class="pill pill-success">{{ documentCount }} file{{ documentCount === 1 ? '' : 's' }}</span>
                <svg class="collapse-caret" viewBox="0 0 24 24" aria-hidden="true">
                  <path d="m6 9 6 6 6-6" />
                </svg>
              </span>
            </summary>

            <p v-if="filesPending" class="doc-empty">Loading documents…</p>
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
                    <svg class="doc-action-icon" viewBox="0 0 24 24" aria-hidden="true">
                      <path d="M12 16V4m0 0L7 9m5-5 5 5M5 20h14" />
                    </svg>
                    Upload
                  </button>
                </div>
                <p v-if="group.files.length === 0" class="doc-empty">No document uploaded.</p>
                <div v-for="file in group.files" :key="file.id" class="doc-row">
                  <span class="doc-icon">
                    <svg viewBox="0 0 24 24" aria-hidden="true">
                      <path d="M6 3h8l4 4v14H6z" />
                      <path d="M14 3v5h5" />
                    </svg>
                  </span>
                  <span class="doc-copy">
                    <span class="doc-name" :title="file.original_name">{{
                      file.document_type_name ?? file.original_name
                    }}</span>
                    <span class="doc-meta">
                      <span class="mono">{{ formatBytes(file.size_bytes) }}</span>
                      <span>·</span>
                      <span>{{ formatBusinessDate(file.uploaded_at.slice(0, 10)) }}</span>
                    </span>
                    <span v-if="file.remark" class="doc-remark">{{ file.remark }}</span>
                    <span v-if="fileError?.id === file.id" class="doc-error">{{ fileError.message }}</span>
                  </span>
                  <span class="doc-actions">
                    <button
                      v-if="file.has_file"
                      class="btn btn-secondary btn-xs"
                      type="button"
                      :disabled="downloading === file.id"
                      @click="download(file)"
                    >
                      <svg class="doc-action-icon" viewBox="0 0 24 24" aria-hidden="true">
                        <path d="M12 4v12m0 0 5-5m-5 5-5-5M5 20h14" />
                      </svg>
                      {{ downloading === file.id ? 'Downloading…' : 'Download' }}
                    </button>
                    <button v-if="canDelete" class="link-danger" type="button" @click="askDelete(file)">Delete</button>
                    <span v-else class="doc-unavailable" title="The V3 volume never held this file">
                      File unavailable
                    </span>
                  </span>
                </div>
              </section>
            </div>
          </details>

          <details class="card card--tinted card--amber card--collapsible">
            <summary class="card-head">
              <span class="card-head-title">
                <span class="card-icon">
                  <svg viewBox="0 0 24 24" aria-hidden="true">
                    <path d="M4 7h16v12H4zM8 7V5h8v2" />
                    <path d="M8 12h8M8 15h5" />
                  </svg>
                </span>
                <h2>Investigation claim</h2>
              </span>
              <span class="card-head-right">
                <span class="pill" :class="detail.claim ? 'pill-warning' : 'pill-neutral'">{{
                  detail.claim ? 'Captured' : 'Not captured'
                }}</span>
                <svg class="collapse-caret" viewBox="0 0 24 24" aria-hidden="true">
                  <path d="m6 9 6 6 6-6" />
                </svg>
              </span>
            </summary>
            <template v-if="detail.claim">
              <div class="claim-list">
                <div v-for="row in claimRows" :key="row.label" class="claim-row">
                  <span>{{ row.label }}</span><span class="mono">{{ formatMoney(row.value) }}</span>
                </div>
              </div>
              <div class="claim-total">
                <span>Total claim</span><span class="mono">{{ formatMoney(detail.claim.total) }}</span>
              </div>
            </template>
            <p v-else class="doc-empty">No claim captured for this file yet.</p>
          </details>
        </div>

        <aside class="rail">
          <details class="card card--tinted card--violet card--collapsible" open>
            <summary class="card-head">
              <span class="card-head-title">
                <span class="card-icon">
                  <svg viewBox="0 0 24 24" aria-hidden="true">
                    <circle cx="9" cy="8" r="3" />
                    <path d="M3 20c0-3 2.7-5 6-5s6 2 6 5M16 4.4a3 3 0 0 1 0 5.2M18 15c2 0 3.5 1.6 3.5 4" />
                  </svg>
                </span>
                <h2>Assignments</h2>
              </span>
              <span class="card-head-right">
                <span class="pill pill-info">{{ assignments.length }} total</span>
                <svg class="collapse-caret" viewBox="0 0 24 24" aria-hidden="true">
                  <path d="m6 9 6 6 6-6" />
                </svg>
              </span>
            </summary>
            <ol v-if="assignments.length > 0" class="timeline">
              <li v-for="assignment in assignments" :key="assignment.id">
                <span class="timeline-dot" :class="{ 'is-active': assignment.ended_at === null }"></span>
                <span class="timeline-copy">
                  <span class="timeline-role">{{ roleLabel(assignment.role_type) }}</span>
                  <span class="timeline-who">{{ assignment.user_name }}</span>
                  <span class="timeline-when">
                    {{ formatMoment(assignment.assigned_at) }}
                    <template v-if="assignment.ended_at">
                      · ended {{ assignment.end_reason?.toLowerCase() ?? '' }}
                    </template>
                    <template v-else> · <span class="timeline-active">active</span></template>
                  </span>
                  <button
                    v-if="canTransferAssignment(assignment)"
                    class="btn btn-secondary btn-xs transfer-btn"
                    type="button"
                    @click.stop.prevent="openTransfer(assignment)"
                  >
                    Transfer
                  </button>
                </span>
              </li>
            </ol>
            <p v-else class="doc-empty">No assignments recorded.</p>
          </details>

          <details class="card card--collapsible" open>
            <summary class="card-head">
              <span class="card-head-title"><h2>Recent activity</h2></span>
              <span class="card-head-right">
                <button
                  v-if="canViewAllActivity"
                  class="btn btn-secondary btn-xs activity-all"
                  type="button"
                  @click.stop.prevent="activityOpen = true"
                >
                  View all
                </button>
                <svg class="collapse-caret" viewBox="0 0 24 24" aria-hidden="true">
                  <path d="m6 9 6 6 6-6" />
                </svg>
              </span>
            </summary>
            <p v-if="activityPending" class="doc-empty">Loading activity…</p>
            <p v-else-if="activityError" class="doc-empty">Could not load activity.</p>
            <ActivityFeed v-else-if="recentActivity && recentActivity.length > 0" :events="recentActivity" dense />
            <p v-else class="doc-empty">No activity recorded.</p>
          </details>

          <details class="card card--collapsible" open>
            <summary class="card-head">
              <span class="card-head-title"><h2>File summary</h2></span>
              <span class="card-head-right">
                <svg class="collapse-caret" viewBox="0 0 24 24" aria-hidden="true">
                  <path d="m6 9 6 6 6-6" />
                </svg>
              </span>
            </summary>
            <div class="facts facts--single">
              <div class="fact">
                <dt>Created</dt>
                <dd>{{ formatTimestamp(detail.created_at) }}</dd>
              </div>
              <div class="fact">
                <dt>Last updated</dt>
                <dd>{{ formatTimestamp(detail.updated_at) }}</dd>
              </div>
              <div class="fact">
                <dt>Documents</dt>
                <dd>{{ documentCount }}</dd>
              </div>
            </div>
          </details>
        </aside>
      </div>

      <section v-if="cancelTransition" class="danger-zone" aria-labelledby="danger-title">
        <h2 id="danger-title">Cancel casefile</h2>
        <p>
          The file stays in the archive with its history. A reason is required and the action is recorded. This is
          deliberately separated from the workflow actions above.
        </p>
        <button class="btn btn-danger btn-sm" type="button" @click="openAction(cancelTransition)">
          <svg class="danger-icon" viewBox="0 0 24 24" aria-hidden="true">
            <circle cx="12" cy="12" r="8" />
            <path d="m7 7 10 10" />
          </svg>
          Cancel casefile
        </button>
      </section>

      <CasefileEditDialog v-if="editing" :casefile="detail" @close="editing = false" @saved="onEdited" />
      <CasefileEditDialog
        v-if="assigning && detail"
        :casefile="detail"
        assign-branch
        @close="assigning = false"
        @saved="onAssigned"
      />

      <AppDialog
        v-if="transferTarget"
        :title="transferTarget.role_type === 'CLERK' ? 'Transfer clerk' : 'Transfer adjuster'"
        tone="info"
        @close="closeTransfer"
      >
        <p class="form-note">
          Move this {{ transferTarget.role_type === 'CLERK' ? 'clerk' : 'adjuster' }} role to another person in the file
          branch. The stage does not change.
        </p>
        <label class="field">
          <span class="field-label">New {{ transferTarget.role_type === 'CLERK' ? 'clerk' : 'adjuster' }}</span>
          <select v-model="transferUser" class="input" :disabled="transferAssigneesPending">
            <option value="" disabled>{{ transferAssigneesPending ? 'Loading...' : 'Choose a person' }}</option>
            <option v-for="person in transferAssignees ?? []" :key="person.id" :value="person.id">
              {{ person.username }} — {{ person.full_name }}
            </option>
          </select>
        </label>
        <label class="field">
          <span class="field-label">Reason (optional)</span>
          <textarea v-model="transferComment" class="input transfer-note" rows="2"></textarea>
        </label>
        <p v-if="transferError" class="form-error" role="alert">{{ transferError }}</p>
        <template #footer>
          <button class="btn btn-secondary" type="button" :disabled="transferring" @click="closeTransfer">
            Cancel
          </button>
          <button
            class="btn btn-primary"
            type="button"
            :disabled="transferring || transferAssigneesPending"
            @click="submitTransfer"
          >
            {{ transferring ? 'Transferring...' : 'Transfer' }}
          </button>
        </template>
      </AppDialog>

      <AppDialog
        v-if="chosen"
        :title="actionLabel(chosen.action)"
        :tone="chosen.action === 'CANCEL' ? 'danger' : 'info'"
        @close="closeAction"
      >
        <p class="dialog-note">
          Moves the file to <strong>{{ chosen.to_phase }}</strong> / {{ chosen.to_state }}.
        </p>

        <label v-if="needsBranch" class="field">
          <span class="field-label">Branch</span>
          <select v-model="branchId" class="input">
            <option value="" disabled>Choose a branch</option>
            <option v-for="branch in branches ?? []" :key="branch.id" :value="branch.id">
              {{ branch.code }} — {{ branch.name }}
            </option>
          </select>
        </label>

        <label v-if="needsAssignee" class="field">
          <span class="field-label">{{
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

        <label v-if="chosen.action === 'INVOICE'" class="field">
          <span class="field-label">Invoice number</span>
          <input v-model="invoiceNo" class="input" type="text" autocomplete="off" />
        </label>

        <label v-if="chosen.action === 'INVOICE'" class="field">
          <span class="field-label">Invoice total</span>
          <input
            v-model="invoiceTotal"
            class="input"
            type="text"
            inputmode="decimal"
            placeholder="1234.56"
            @blur="invoiceTotal = normalizeMoneyInput(invoiceTotal) ?? invoiceTotal"
          />
          <small>Digits with up to two decimals; 1500 becomes 1500.00.</small>
        </label>

        <label v-if="chosen.action === 'INVOICE'" class="field">
          <span class="field-label">Fee note (optional)</span>
          <textarea v-model="invoiceNote" class="input input-area" rows="2"></textarea>
        </label>

        <div v-if="chosen.action === 'COMPLETE_INVESTIGATION'" class="claim-block">
          <p class="dialog-note">Please enter your claim amounts (MYR). Use <strong>0.00</strong> if not applicable.</p>
          <div class="claim-grid">
            <label v-for="field in CLAIM_FIELDS" :key="field.key" class="field">
              <span class="field-label">{{ field.label }}</span>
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
            You are submitting <strong>0.00</strong> for every claim category. Press "Confirm 0.00" to proceed.
          </p>
        </div>

        <div v-if="chosen.action === 'COMPLETE_INVESTIGATION'" class="confirmation-block">
          <label class="check-row">
            <input v-model="claimChecked" type="checkbox" />
            <span>I have checked the claim amount and all in order.</span>
          </label>
        </div>

        <div v-if="chosen.action === 'COMPLETE_EDITING'" class="confirmation-block">
          <p class="dialog-note">The edited case report must be attached before this step.</p>
          <label class="check-row" :class="{ 'is-disabled': !hasEditedReport }">
            <input v-model="uploadConfirmed" type="checkbox" :disabled="!hasEditedReport" />
            <span>I have uploaded the edited case report.</span>
          </label>
          <p v-if="!hasEditedReport" class="claim-warning" role="alert">
            No file is attached to the Editor's Report section.
            <button v-if="canUploadSection('EDITED')" class="btn-link" type="button" @click="uploadEditedReport">
              Upload now
            </button>
          </p>
        </div>

        <label v-if="chosen.requires_comment" class="field">
          <span class="field-label">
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
            class="btn btn-sm"
            :class="chosen.action === 'CANCEL' ? 'btn-danger' : 'btn-primary'"
            type="button"
            :disabled="submitting || !canSubmit"
            @click="submitAction"
          >
            {{ submitting ? 'Applying…' : zeroConfirm ? 'Confirm 0.00' : 'Apply' }}
          </button>
        </template>
      </AppDialog>

      <AppDialog
        v-if="fraudDialog"
        title="Change case status"
        :tone="fraudStatus === 'FRAUD' ? 'danger' : 'info'"
        @close="closeFraudDialog"
      >
        <p class="dialog-note">
          This changes the casefile's Genuine / Suspected Fraud / Fraud status. The remark is recorded in the audit
          feed.
        </p>

        <label class="field">
          <span class="field-label">Case status</span>
          <select v-model="fraudStatus" class="input">
            <option v-for="option in fraudOptions" :key="option.value" :value="option.value">
              {{ option.label }}
            </option>
          </select>
        </label>

        <label class="field">
          <span class="field-label">Remark (required)</span>
          <textarea v-model="fraudRemark" class="input input-area" rows="3" required></textarea>
        </label>

        <p v-if="fraudError" class="dialog-error" role="alert">{{ fraudError }}</p>

        <template #footer>
          <button class="btn btn-secondary btn-sm" type="button" :disabled="fraudSaving" @click="closeFraudDialog">
            Cancel
          </button>
          <button class="btn btn-danger btn-sm" type="button" :disabled="fraudSaving" @click="saveFraudStatus">
            {{ fraudSaving ? 'Saving.' : 'Save status' }}
          </button>
        </template>
      </AppDialog>

      <AppDialog v-if="uploadSection" title="Upload document" tone="success" @close="closeUpload">
        <p class="dialog-note">Section: {{ uploadSection ? sectionTitle(uploadSection) : '' }}</p>

        <label class="field">
          <span class="field-label">Document type</span>
          <select v-model="uploadTypeId" class="input" :disabled="documentTypesPending">
            <option value="">Unknown</option>
            <option v-for="type in documentTypes ?? []" :key="type.id" :value="type.id">{{ type.name_en }}</option>
          </select>
        </label>

        <label class="field">
          <span class="field-label">File</span>
          <span class="file-drop" @dragover.prevent @drop.prevent="onDropFile">
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M12 16V4m0 0L7 9m5-5 5 5M5 20h14" />
            </svg>
            <span><strong>Drop a file or choose one</strong></span>
            <span class="hint">PDF, Word, Excel, image, RTF or ZIP · 25 MB maximum</span>
            <input
              class="file-input"
              type="file"
              accept=".pdf,.doc,.docm,.docx,.dot,.xls,.xlsx,.jpg,.jpeg,.jfif,.png,.bmp,.tif,.tiff,.gif,.rtf,.zip"
              @change="onUploadFile"
            />
          </span>
        </label>

        <label class="field">
          <span class="field-label">Document remark</span>
          <input
            v-model="uploadRemark"
            class="input"
            type="text"
            maxlength="255"
            placeholder="Optional note for this document"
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

      <AppDialog v-if="deleteTarget" title="Delete document" tone="danger" @close="closeDelete">
        <p class="dialog-note">
          Delete <strong>{{ deleteTarget.document_type_name ?? deleteTarget.original_name }}</strong>?
        </p>
        <p class="dialog-note">The metadata is hidden and the file is retained for audit.</p>
        <p v-if="deleteError" class="dialog-error" role="alert">{{ deleteError }}</p>

        <template #footer>
          <button class="btn btn-secondary btn-sm" type="button" :disabled="deleting" @click="closeDelete">
            Cancel
          </button>
          <button class="btn btn-danger btn-sm" type="button" :disabled="deleting" @click="confirmDelete">
            {{ deleting ? 'Deleting…' : 'Delete' }}
          </button>
        </template>
      </AppDialog>

      <AppDialog v-if="activityOpen" title="Casefile activity" tone="info" @close="activityOpen = false">
        <p v-if="allActivityPending" class="doc-empty">Loading activity…</p>
        <ActivityFeed v-else-if="allActivity && allActivity.length > 0" :events="allActivity" />
        <p v-else class="doc-empty">No activity recorded.</p>
      </AppDialog>

      <AppDialog v-if="commentToDelete" title="Delete comment" tone="danger" @close="closeDeleteComment">
        <p class="dialog-note">Delete this comment? It is hidden from the thread; the audit event remains.</p>
        <p class="comment-preview">{{ commentToDelete.body }}</p>
        <p v-if="commentDeleteError" class="dialog-error" role="alert">{{ commentDeleteError }}</p>

        <template #footer>
          <button
            class="btn btn-secondary btn-sm"
            type="button"
            :disabled="commentDeleting"
            @click="closeDeleteComment"
          >
            Cancel
          </button>
          <button class="btn btn-danger btn-sm" type="button" :disabled="commentDeleting" @click="confirmDeleteComment">
            {{ commentDeleting ? 'Deleting…' : 'Delete' }}
          </button>
        </template>
      </AppDialog>
    </template>
  </AppShell>
</template>

<style scoped>
/* The sticky header must not cover the documents card after "Open documents". */
#documents {
  scroll-margin-top: 84px;
}

.breadcrumb {
  display: flex;
  align-items: center;
  gap: var(--space-6);
  color: var(--color-ash-gray);
  font-size: var(--text-date);
}

.breadcrumb a {
  color: var(--color-graphite);
  text-decoration: none;
}

.breadcrumb a:hover {
  color: var(--color-ink);
}

.sep {
  color: var(--color-fog-gray);
}

.state {
  padding: var(--space-24) 0;
  color: var(--color-graphite);
}

.state-error {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-12);
  color: var(--color-danger);
}

.page-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: var(--space-24);
  margin-top: 14px;
}

.stage-line {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: var(--space-8);
}

.fraud-pill {
  display: inline-flex;
  align-items: center;
  gap: 4px;
}

.fraud-shield {
  width: 12px;
  height: 12px;
  fill: none;
  stroke: currentColor;
  stroke-linecap: round;
  stroke-linejoin: round;
  stroke-width: 1.8;
}

.fraud-pill.is-genuine {
  background: var(--color-success-wash);
  color: var(--color-success);
}

.fraud-pill.is-suspected {
  background: var(--color-warning-wash);
  color: var(--color-warning-strong);
}

.fraud-pill.is-fraud {
  background: var(--color-danger-wash);
  color: var(--color-danger-strong);
}

.case-reference {
  margin-top: var(--space-8);
  color: var(--color-ink);
  font-family: var(--font-mono);
  font-size: 15px;
  font-weight: var(--weight-medium);
  letter-spacing: -0.1px;
}

.page-title {
  margin-top: var(--space-4);
  font-size: var(--text-heading);
  letter-spacing: -0.28px;
}

.page-title .quiet {
  color: var(--color-ash-gray);
  font-weight: var(--weight-regular);
}

.page-subtitle {
  margin-top: var(--space-4);
  color: var(--color-graphite);
  font-size: var(--text-date);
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

.pill-warning {
  background: var(--color-warning-wash);
  color: var(--color-warning-strong);
}

.pill-success {
  background: var(--color-success-wash);
  color: var(--color-success);
}

.pill-neutral {
  background: var(--color-chip-gray);
  color: var(--color-graphite);
}

/* Menus ------------------------------------------------------------------------------------------------------- */

.menu {
  position: relative;
}

.menu > summary {
  list-style: none;
}

.menu > summary::-webkit-details-marker {
  display: none;
}

.menu-panel {
  position: absolute;
  z-index: 20;
  top: calc(100% + 6px);
  left: 0;
  min-width: 200px;
  padding: var(--space-6);
  border: 1px solid var(--color-hairline);
  border-radius: var(--radius-inner);
  background: var(--color-paper);
  box-shadow: var(--shadow-product-window);
}

.head-menu .menu-panel {
  right: 0;
  left: auto;
}

.menu-item {
  display: flex;
  align-items: center;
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

.menu-item:hover {
  background: var(--color-mist-panel);
  color: var(--color-ink);
}

.menu-item.danger {
  color: var(--color-danger);
}

.menu-item.danger:hover {
  background: var(--color-danger-wash);
}

.icon-btn {
  display: grid;
  width: 34px;
  height: 34px;
  place-items: center;
  border: 1px solid var(--color-hairline);
  border-radius: var(--radius-button);
  background: var(--color-paper);
  color: var(--color-graphite);
  cursor: pointer;
  list-style: none;
}

.icon-btn::-webkit-details-marker {
  display: none;
}

.icon-btn:hover {
  background: var(--color-mist-panel);
  color: var(--color-ink);
}

.icon-btn svg {
  width: 16px;
  height: 16px;
  fill: currentColor;
}

.chevron {
  width: 14px;
  height: 14px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.8;
  stroke-linecap: round;
  stroke-linejoin: round;
}

/* Case ribbon ------------------------------------------------------------------------------------------------- */

.case-ribbon {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-16);
  overflow: hidden;
  margin-top: 20px;
  padding: 12px 16px;
  border: 1px solid var(--color-hairline);
  border-radius: var(--radius-card);
  background: var(--color-paper);
}

.case-ribbon::before {
  position: absolute;
  inset: 0 0 auto;
  height: 2px;
  background: linear-gradient(90deg, var(--color-primary), var(--color-accent));
  content: '';
}

.ribbon-items {
  display: flex;
  align-items: stretch;
  flex-wrap: wrap;
  gap: var(--space-16);
}

.ribbon-item {
  display: flex;
  align-items: center;
  gap: var(--space-8);
  min-height: 32px;
  padding: 3px 20px 3px 0;
  box-shadow: inset -1px 0 0 var(--color-hairline);
}

.ribbon-item:last-child {
  padding-right: 0;
  box-shadow: none;
}

.ribbon-icon {
  display: grid;
  width: 28px;
  height: 28px;
  flex: 0 0 auto;
  place-items: center;
  border-radius: 7px;
  background: var(--color-info-wash);
  color: var(--color-primary);
}

.ribbon-icon.green {
  background: var(--color-success-wash);
  color: var(--color-success);
}

.ribbon-icon svg {
  width: 15px;
  height: 15px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.7;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.ribbon-copy {
  display: grid;
  gap: 0;
}

.ribbon-label {
  color: var(--color-ash-gray);
  font-size: 10px;
  font-weight: var(--weight-medium);
  letter-spacing: 0.4px;
  line-height: 1.15;
  text-transform: uppercase;
}

.ribbon-value {
  color: var(--color-ink);
  font-size: var(--text-date);
  font-weight: var(--weight-medium);
  line-height: 1.2;
}

.ribbon-avatar {
  display: grid;
  width: 30px;
  height: 30px;
  flex: 0 0 auto;
  place-items: center;
  border-radius: 50%;
  background: var(--color-info-wash);
  color: var(--color-primary);
  font-size: 11px;
  font-weight: var(--weight-medium);
}

/* Stage track ------------------------------------------------------------------------------------------------- */

.stage-panel {
  margin-top: var(--space-16);
  padding: 16px 20px 12px;
  border: 1px solid var(--color-hairline);
  border-radius: var(--radius-card);
  background: var(--color-paper);
}

.stage-panel-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-12);
  margin-bottom: var(--space-12);
}

.label {
  color: var(--color-ash-gray);
  font-size: 10px;
  font-weight: var(--weight-medium);
  letter-spacing: 0.5px;
  text-transform: uppercase;
}

.stage-track {
  display: flex;
  margin: 0;
  padding: 0;
  list-style: none;
}

.stage-step {
  --stage-color: var(--color-fog-gray);
  position: relative;
  display: grid;
  flex: 1;
  justify-items: center;
  gap: 6px;
  color: var(--color-ash-gray);
  font-size: var(--text-date);
  text-align: center;
}

.stage-step::before,
.stage-step::after {
  position: absolute;
  top: 6px;
  height: 1px;
  background: var(--color-hairline);
  content: '';
}

.stage-step::before {
  right: 50%;
  left: 0;
}

.stage-step::after {
  right: 0;
  left: 50%;
}

.stage-step:first-child::before,
.stage-step:last-child::after {
  display: none;
}

.stage-step.is-done::before,
.stage-step.is-done::after {
  background: var(--stage-color);
}

.stage-step.is-current::before {
  background: var(--stage-color);
}

.stage-dot {
  z-index: 1;
  width: 11px;
  height: 11px;
  border: 2px solid var(--color-hairline);
  border-radius: 50%;
  background: var(--color-paper);
}

.stage-step.is-done .stage-dot,
.stage-step.is-current .stage-dot {
  border-color: var(--stage-color);
  background: var(--stage-color);
}

.stage-step.is-current .stage-dot {
  box-shadow: 0 0 0 4px color-mix(in srgb, var(--stage-color) 16%, transparent);
}

.stage-step.is-current .stage-name {
  color: var(--color-ink);
  font-weight: var(--weight-medium);
}

.stage-step:not(.is-done):not(.is-current) .stage-name {
  color: var(--color-fog-gray);
}

.stage-step[data-stage='new'] {
  --stage-color: #64748b;
}

.stage-step[data-stage='investigation'] {
  --stage-color: #0d4e95;
}

.stage-step[data-stage='editing'] {
  --stage-color: #4f46e5;
}

.stage-step[data-stage='approval'] {
  --stage-color: #b45309;
}

.stage-step[data-stage='formatting'] {
  --stage-color: #0f766e;
}

.stage-step[data-stage='invoicing'] {
  --stage-color: #0369a1;
}

.stage-step[data-stage='dispatch'] {
  --stage-color: #0d4e95;
}

.stage-step[data-stage='closed'] {
  --stage-color: #057a3c;
}

.stage-step.is-closed .stage-dot {
  border-color: var(--color-accent);
}

.stage-step.is-closed .stage-name {
  color: var(--color-success);
}

.stage-step.is-closed.is-done .stage-dot,
.stage-step.is-closed.is-current .stage-dot {
  background: var(--color-accent);
}

.stage-cancelled {
  color: var(--color-danger);
  font-size: var(--text-date);
}

/* Layout ------------------------------------------------------------------------------------------------------ */

.layout {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 320px;
  align-items: start;
  gap: var(--space-24);
  margin-top: var(--space-24);
}

.main,
.rail,
.case-details {
  display: grid;
  gap: var(--space-16);
}

.rail {
  position: sticky;
  top: 88px;
}

/* Workflow ---------------------------------------------------------------------------------------------------- */

.workflow {
  padding: 20px;
  border: 1px solid var(--color-hairline);
  border-radius: var(--radius-card);
  background: linear-gradient(180deg, #fbfbfb 0%, var(--color-paper) 70%);
}

.workflow-top {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: var(--space-16);
}

.workflow h2 {
  margin-top: 2px;
  font-size: 18px;
  letter-spacing: -0.2px;
}

.workflow-copy {
  max-width: 58ch;
  margin-top: var(--space-6);
  color: var(--color-graphite);
  font-size: var(--text-date);
}

.workflow-actions {
  display: flex;
  align-items: stretch;
  flex-wrap: wrap;
  gap: var(--space-8);
  margin-top: var(--space-16);
  padding-top: var(--space-16);
  border-top: 1px solid var(--color-hairline);
}

.workflow-action {
  display: inline-flex;
  min-width: 118px;
  min-height: 64px;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 5px;
  padding: 8px 14px;
  border: 0;
  border-radius: 12px;
  color: var(--color-paper);
  font-family: inherit;
  font-size: 11px;
  font-weight: var(--weight-medium);
  line-height: 1.2;
  text-align: center;
  cursor: pointer;
  box-shadow: 0 6px 14px -8px rgba(13, 13, 13, 0.5);
  transition:
    transform 150ms var(--ease-out),
    filter 150ms var(--ease-out);
}

.workflow-action:hover {
  filter: brightness(1.06);
  transform: translateY(-1px);
}

.workflow-action:active {
  transform: translateY(0);
}

.workflow-action:focus-visible {
  outline: 2px solid var(--color-ink);
  outline-offset: 2px;
}

.workflow-action.tone-blue {
  background: var(--color-primary);
}

.workflow-action.tone-green {
  background: var(--color-success);
}

.workflow-action.tone-amber {
  background: var(--color-warning);
}

.workflow-action.tone-violet {
  background: #6d28d9;
}

.workflow-action.tone-teal {
  background: #0f766e;
}

.workflow-action.tone-rose {
  background: #be123c;
}

.workflow-action.tone-slate {
  background: #475569;
}

.workflow-note {
  align-self: center;
  margin-left: auto;
  color: var(--color-ash-gray);
  font-size: var(--text-date);
}

.workflow-foot {
  display: flex;
  justify-content: space-between;
  gap: var(--space-12);
  margin-top: var(--space-12);
  color: var(--color-ash-gray);
  font-size: var(--text-date);
}

.workflow-foot a {
  color: var(--color-primary);
  text-decoration: none;
}

.workflow-foot a:hover {
  text-decoration: underline;
}

/* Cards ------------------------------------------------------------------------------------------------------- */

.card {
  border: 1px solid var(--color-hairline);
  border-radius: var(--radius-card);
  background: var(--color-paper);
  padding: 20px;
}

.card--collapsible {
  padding: 20px;
}

.card--collapsible > summary.card-head {
  list-style: none;
  cursor: pointer;
  user-select: none;
}

.card--collapsible > summary.card-head::marker {
  content: '';
}

.card--collapsible > summary.card-head::-webkit-details-marker {
  display: none;
}

.card--collapsible > summary.card-head:focus-visible {
  border-radius: var(--radius-card);
  outline: 2px solid var(--focus-ring);
  outline-offset: -2px;
}

.card--tinted .card-head {
  margin: -20px -20px 14px;
  padding: 12px 20px;
  border-bottom: 1px solid #d6e6f5;
  border-radius: var(--radius-card) var(--radius-card) 0 0;
  background: var(--color-info-wash);
}

.card--green .card-head {
  border-bottom-color: #cce8d9;
  background: var(--color-success-wash);
}

.card--amber .card-head {
  border-bottom-color: #f5dfb9;
  background: var(--color-warning-wash);
}

.card--violet .card-head {
  border-bottom-color: #e5def4;
  background: #f6f3fc;
}

.card--collapsible:not([open]) {
  padding-bottom: 0;
}

.card--collapsible:not([open]) > summary.card-head {
  margin-bottom: 0;
  border-radius: var(--radius-card);
}

.card--collapsible:not([open]) .collapse-caret {
  transform: rotate(-90deg);
}

.card-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-12);
  margin-bottom: 14px;
}

.card-head h2 {
  font-size: 15px;
  letter-spacing: 0;
}

.card-head-title {
  display: flex;
  align-items: center;
  gap: 9px;
  min-width: 0;
}

.card-head-title h2 {
  margin: 0;
}

.card-head-right {
  display: flex;
  flex: 0 0 auto;
  align-items: center;
  gap: 9px;
}

.card-icon {
  display: grid;
  width: 26px;
  height: 26px;
  flex: 0 0 auto;
  place-items: center;
  border: 1px solid rgba(13, 78, 149, 0.18);
  border-radius: 7px;
  background: rgba(255, 255, 255, 0.72);
  color: var(--color-primary);
}

.card-icon svg {
  width: 14px;
  height: 14px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.7;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.collapse-caret {
  width: 16px;
  height: 16px;
  flex: 0 0 auto;
  fill: none;
  stroke: var(--color-ash-gray);
  stroke-width: 1.8;
  stroke-linecap: round;
  stroke-linejoin: round;
  transition: transform 180ms var(--ease-out);
}

.btn-edit {
  background: var(--color-warning-wash);
  color: var(--color-warning-strong);
  box-shadow: inset 0 0 0 1px #f2c078;
}

.btn-edit:hover:not(:disabled) {
  background: #fff1d6;
}

.btn-sm {
  height: 30px;
  padding: 0 var(--space-12);
}

.edit-icon {
  width: 12px;
  height: 12px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.8;
  stroke-linecap: round;
  stroke-linejoin: round;
}

/* Facts ------------------------------------------------------------------------------------------------------- */

.facts {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 0 var(--space-24);
}

.facts--single {
  grid-template-columns: minmax(0, 1fr);
}

.fact {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: var(--space-12);
  padding: 7px 0;
  border-bottom: 1px solid var(--color-hairline);
  font-size: var(--text-date);
}

.fact:last-child {
  border-bottom: 0;
}

.fact dt {
  color: var(--color-ash-gray);
  white-space: nowrap;
}

.fact dd {
  margin: 0;
  color: var(--color-ink);
  text-align: right;
  overflow-wrap: anywhere;
}

.fact--wide {
  grid-column: 1 / -1;
  justify-content: flex-start;
  gap: var(--space-24);
}

.fact--wide dd {
  text-align: left;
}

/* Documents --------------------------------------------------------------------------------------------------- */

.doc-groups {
  display: grid;
  gap: 0;
}

.doc-group + .doc-group {
  margin-top: var(--space-16);
  padding-top: var(--space-16);
  border-top: 1px solid var(--color-hairline);
}

.doc-group-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-12);
}

.doc-group h3 {
  color: var(--color-ink);
  font-size: var(--text-date);
  font-weight: var(--weight-medium);
}

.doc-row {
  display: flex;
  align-items: center;
  gap: var(--space-10);
  padding: 8px 0;
  border-bottom: 1px solid var(--color-hairline);
}

.doc-row:last-child {
  border-bottom: 0;
}

.doc-icon {
  display: grid;
  width: 28px;
  height: 28px;
  flex: 0 0 auto;
  place-items: center;
  border-radius: 7px;
  background: var(--color-info-wash);
  color: var(--color-primary);
}

.doc-icon svg {
  width: 14px;
  height: 14px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.7;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.doc-copy {
  display: grid;
  min-width: 0;
  gap: 1px;
}

.doc-name {
  overflow: hidden;
  color: var(--color-ink);
  font-size: var(--text-date);
  font-weight: var(--weight-medium);
  text-overflow: ellipsis;
  white-space: nowrap;
}

.doc-meta {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
  color: var(--color-ash-gray);
  font-size: 11px;
}

.doc-remark {
  display: block;
  margin-top: 1px;
  color: var(--color-graphite);
  font-size: 11px;
  line-height: 1.45;
}

.doc-actions {
  display: flex;
  flex: 0 0 auto;
  align-items: center;
  gap: var(--space-6);
  margin-left: auto;
}

.doc-action-icon {
  width: 12px;
  height: 12px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.8;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.link-danger {
  padding: 0;
  border: 0;
  background: none;
  color: var(--color-danger);
  font-size: 11px;
  text-decoration: none;
  cursor: pointer;
}

.link-danger:hover {
  text-decoration: underline;
  text-underline-offset: 2px;
}

.doc-unavailable {
  color: var(--color-ash-gray);
  font-size: 11px;
}

.doc-error {
  color: var(--color-danger);
  font-size: 11px;
}

.doc-empty {
  margin-top: var(--space-8);
  color: var(--color-ash-gray);
  font-size: var(--text-date);
}

/* Comments ---------------------------------------------------------------------------------------------------- */

.activity-all {
  font-size: var(--text-date);
}

.comment-thread {
  display: grid;
  gap: 0;
  margin: 0;
  padding: 0;
  list-style: none;
}

.comment {
  padding: 10px 0;
  border-bottom: 1px solid var(--color-hairline);
}

.comment:last-child {
  border-bottom: 0;
}

.comment-meta {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 4px 10px;
}

.comment-author {
  color: var(--color-ink);
  font-size: var(--text-date);
  font-weight: var(--weight-medium);
}

.comment-meta time {
  color: var(--color-ash-gray);
  font-size: 11px;
}

.comment-delete {
  margin-left: auto;
}

.comment-body {
  margin-top: 4px;
  color: var(--color-graphite);
  font-size: var(--text-date);
  line-height: 1.55;
  overflow-wrap: anywhere;
  white-space: pre-wrap;
}

.comment-compose {
  display: grid;
  gap: var(--space-8);
  margin-top: var(--space-16);
  padding-top: var(--space-16);
  border-top: 1px solid var(--color-hairline);
}

.comment-input {
  height: auto;
  min-height: 64px;
  padding: var(--space-10) var(--space-12);
  font-size: var(--text-date);
  resize: vertical;
}

.comment-compose-foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-12);
}

.comment-hint {
  color: var(--color-ash-gray);
  font-size: 11px;
  font-variant-numeric: tabular-nums;
}

.comment-preview {
  margin: 0;
  padding: 10px 12px;
  border-left: 3px solid var(--color-hairline);
  border-radius: 0 var(--radius-nav) var(--radius-nav) 0;
  background: var(--color-mist-panel);
  color: var(--color-graphite);
  font-size: var(--text-date);
  line-height: 1.55;
  overflow-wrap: anywhere;
  white-space: pre-wrap;
}

/* Claim ------------------------------------------------------------------------------------------------------- */

.claim-list {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 0 var(--space-24);
}

.claim-row {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: var(--space-12);
  padding: 6px 0;
  border-bottom: 1px solid var(--color-hairline);
  font-size: var(--text-date);
}

.claim-row span:first-child {
  color: var(--color-ash-gray);
}

.claim-row span:last-child {
  color: var(--color-ink);
}

.claim-total {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: var(--space-12);
  margin-top: var(--space-10);
  padding-top: var(--space-10);
  border-top: 1px solid var(--color-hairline);
  color: var(--color-ink);
  font-size: var(--text-date);
  font-weight: var(--weight-medium);
}

.claim-total span:last-child {
  font-size: var(--text-body);
}

/* Assignments ------------------------------------------------------------------------------------------------- */

.timeline {
  display: grid;
  gap: var(--space-12);
  margin: 0;
  padding: 0;
  list-style: none;
}

.timeline li {
  display: grid;
  grid-template-columns: 8px minmax(0, 1fr);
  align-items: start;
  gap: 9px;
}

.timeline-dot {
  width: 7px;
  height: 7px;
  margin-top: 6px;
  border-radius: 50%;
  background: var(--color-fog-gray);
}

.timeline-dot.is-active {
  background: var(--color-success);
}

.timeline-copy {
  display: grid;
  gap: 1px;
  min-width: 0;
}

.timeline-role {
  color: var(--color-ash-gray);
  font-size: 10px;
  font-weight: var(--weight-medium);
  letter-spacing: 0.45px;
  text-transform: uppercase;
}

.timeline-who {
  color: var(--color-ink);
  font-size: var(--text-date);
  font-weight: var(--weight-medium);
  overflow-wrap: anywhere;
}

.timeline-when {
  color: var(--color-ash-gray);
  font-size: 11px;
}

.transfer-btn {
  justify-self: start;
  margin-top: 6px;
}

.transfer-note {
  height: auto;
  min-height: 60px;
  padding: var(--space-10) var(--space-12);
  resize: vertical;
}

.timeline-active {
  color: var(--color-success);
}

/* Danger zone ------------------------------------------------------------------------------------------------- */

.danger-zone {
  margin-top: var(--space-16);
  padding: 16px 20px;
  border: 1px solid #f2b8ae;
  border-radius: var(--radius-card);
  background: var(--color-danger-wash);
}

.danger-zone h2 {
  color: var(--color-danger-strong);
  font-size: 15px;
}

.danger-zone p {
  max-width: 78ch;
  margin-top: var(--space-4);
  color: var(--color-graphite);
  font-size: var(--text-date);
}

.danger-zone .btn {
  margin-top: var(--space-12);
}

.btn-danger {
  background: var(--color-danger);
  color: var(--color-paper);
}

.btn-danger:hover:not(:disabled) {
  background: var(--color-danger-strong);
}

.danger-icon {
  width: 13px;
  height: 13px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.8;
  stroke-linecap: round;
  stroke-linejoin: round;
}

/* Dialogs ----------------------------------------------------------------------------------------------------- */

.dialog-note {
  margin: 0;
  color: var(--color-graphite);
  font-size: var(--text-ui);
}

.input-area {
  height: auto;
  min-height: 76px;
  padding: var(--space-10) var(--space-12);
  resize: vertical;
}

.dialog-error {
  margin: 0;
  color: var(--color-danger);
  font-size: var(--text-date);
}

.dialog-hint {
  color: var(--color-ash-gray);
  font-size: var(--text-date);
}

.file-drop {
  position: relative;
  display: grid;
  justify-items: center;
  gap: 3px;
  padding: 18px 14px;
  border: 1px dashed #b9cfe6;
  border-radius: 10px;
  background: var(--color-mist-panel);
  color: var(--color-graphite);
  text-align: center;
  cursor: pointer;
  transition:
    border-color 140ms var(--ease-out),
    background 140ms var(--ease-out);
}

.file-drop:hover {
  border-color: var(--color-primary);
  background: var(--color-info-wash);
}

.file-drop svg {
  width: 20px;
  height: 20px;
  fill: none;
  stroke: var(--color-primary);
  stroke-width: 1.7;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.file-drop strong {
  color: var(--color-ink);
  font-size: var(--text-date);
  font-weight: var(--weight-medium);
}

.file-drop .hint {
  color: var(--color-ash-gray);
  font-size: 11px;
}

.file-input {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  opacity: 0;
  cursor: pointer;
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
  color: var(--color-danger);
  font-size: var(--text-date);
}

.confirmation-block {
  display: grid;
  gap: var(--space-8);
  padding-top: var(--space-12);
  border-top: 1px solid var(--color-hairline);
}

.check-row {
  display: flex;
  align-items: flex-start;
  gap: var(--space-8);
  color: var(--color-ink);
  font-size: var(--text-ui);
  cursor: pointer;
}

.check-row input {
  margin-top: 2px;
}

.check-row.is-disabled {
  color: var(--color-ash-gray);
  cursor: not-allowed;
}

/* Responsive -------------------------------------------------------------------------------------------------- */

@media (max-width: 1050px) {
  .layout {
    grid-template-columns: minmax(0, 1fr);
  }

  .rail {
    position: static;
  }
}

@media (max-width: 720px) {
  .page-head {
    flex-direction: column;
    gap: var(--space-12);
  }

  .case-ribbon {
    flex-direction: column;
    align-items: flex-start;
  }

  .ribbon-items {
    gap: var(--space-10);
  }

  .ribbon-item {
    padding-right: var(--space-10);
  }

  .stage-panel {
    overflow-x: auto;
  }

  .stage-track {
    min-width: 640px;
  }

  .facts {
    grid-template-columns: minmax(0, 1fr);
  }

  .fact dd {
    text-align: left;
  }

  .claim-list {
    grid-template-columns: minmax(0, 1fr);
  }

  .workflow-top {
    flex-direction: column;
    gap: var(--space-8);
  }

  .workflow-note {
    margin-left: 0;
  }
}

@media (max-width: 560px) {
  .claim-grid {
    grid-template-columns: 1fr;
  }

  .card-head {
    flex-wrap: wrap;
  }
}
</style>
