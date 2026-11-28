<script setup lang="ts">
import { useQuery, useQueryClient } from '@tanstack/vue-query';
import { computed, ref } from 'vue';
import { RouterLink, useRoute } from 'vue-router';

import { ApiError } from '../api/client';
import {
  addClaimNote,
  cancelClaimReceipt,
  claimTransitions,
  getClaim,
  recordClaimReceipt,
  replaceClaimSectionB,
  replaceClaimSectionC,
  transitionClaim,
} from '../api/claims';
import AppDialog from '../components/AppDialog.vue';
import AppShell from '../components/AppShell.vue';
import ClaimStatusPill from '../components/ClaimStatusPill.vue';
import { claimEventDetail, claimEventLabel, claimMonthLabel } from '../lib/claims';
import { formatMoney, formatQuantity, formatTimestamp } from '../lib/format';
import { useAuthStore } from '../stores/auth';
import { useToastStore } from '../stores/toast';

import type { ClaimLine, ClaimTransitionOption } from '@aasb/contracts';

const route = useRoute();
const auth = useAuthStore();
const toast = useToastStore();
const queryClient = useQueryClient();

const id = computed(() => {
  const raw = route.params['id'];
  return Number(Array.isArray(raw) ? raw[0] : raw);
});

const detailQuery = useQuery({
  queryKey: computed(() => ['claim', id.value]),
  queryFn: () => getClaim(id.value),
  enabled: computed(() => Number.isSafeInteger(id.value) && id.value > 0),
});
const { data: group, isPending, isError, error } = detailQuery;

const transitionsQuery = useQuery({
  queryKey: computed(() => ['claim', id.value, 'transitions']),
  queryFn: () => claimTransitions(id.value),
  enabled: computed(() => Number.isSafeInteger(id.value) && id.value > 0),
});
const { data: transitions } = transitionsQuery;

const errorMessage = computed(() => {
  const value = error.value;
  if (value instanceof ApiError && value.code === 'NOT_FOUND') {
    return 'This claim group does not exist, or it is outside your scope.';
  }
  return value instanceof Error ? value.message : 'Could not load this claim group.';
});

const canOverride = computed(() => auth.hasPermission('claim.admin.override'));
const canPay = computed(() => auth.hasPermission('claim.pay'));
const canEditSections = computed(() => {
  const record = group.value;
  if (!record) return false;
  if (record.status !== 'DRAFT' && record.status !== 'PRE-DRAFT') return false;
  return record.adjuster_id === auth.user?.id || canOverride.value;
});

const total = computed(() => {
  const record = group.value;
  if (!record) return '0.00';
  let value = 0;
  for (const line of [...record.lines_a, ...record.lines_b, ...record.lines_c]) value += Number(line.amount);
  return value.toFixed(2);
});

const activeReceiptTotal = computed(() => {
  const receipts = group.value?.receipts ?? [];
  return receipts
    .filter((receipt) => receipt.status === 'ACTIVE')
    .reduce((sum, receipt) => sum + Number(receipt.amount), 0)
    .toFixed(2);
});

async function refreshAll(): Promise<void> {
  await Promise.all([
    queryClient.invalidateQueries({ queryKey: ['claim', id.value] }),
    queryClient.invalidateQueries({ queryKey: ['claim', id.value, 'transitions'] }),
    queryClient.invalidateQueries({ queryKey: ['claims'] }),
  ]);
}

/* ------------------------------------------------------------------------------------------------ transitions */

type TransitionDraft = {
  option: ClaimTransitionOption;
  comment: string;
  reason: string;
  amount: string;
};

const transitionDraft = ref<TransitionDraft | null>(null);
const applying = ref(false);
const transitionError = ref<string | null>(null);

function needsDialog(option: ClaimTransitionOption): boolean {
  return option.requires_comment || option.requires_amount || option.requires_reason;
}

function openTransition(option: ClaimTransitionOption): void {
  if (!needsDialog(option)) {
    void applyTransition(option, {});
    return;
  }
  transitionDraft.value = { option, comment: '', reason: '', amount: total.value };
  transitionError.value = null;
}

async function applyTransition(
  option: ClaimTransitionOption,
  input: { comment?: string; reason?: string; amount?: string },
): Promise<void> {
  const record = group.value;
  if (!record) return;

  applying.value = true;
  transitionError.value = null;
  try {
    await transitionClaim(record.id, {
      status: option.status,
      expected_version: record.row_version,
      ...(input.comment?.trim() ? { comment: input.comment.trim() } : {}),
      ...(input.reason?.trim() ? { reason: input.reason.trim() } : {}),
      ...(input.amount?.trim() ? { paid_amount: input.amount.trim() } : {}),
    });
    transitionDraft.value = null;
    await refreshAll();
    toast.push(`Claim group updated: ${option.label}.`, 'success');
  } catch (caught) {
    const message =
      caught instanceof ApiError || caught instanceof Error ? caught.message : 'Could not change the claim status.';
    if (transitionDraft.value) transitionError.value = message;
    else toast.push(message, 'error');
  } finally {
    applying.value = false;
  }
}

function submitTransition(): void {
  const draft = transitionDraft.value;
  if (!draft) return;
  if (draft.option.requires_comment && !draft.comment.trim()) {
    transitionError.value = 'Enter the reason for the query or rejection.';
    return;
  }
  if (draft.option.requires_reason && !draft.reason.trim()) {
    transitionError.value = 'Enter the override reason. It is written to the audit trail.';
    return;
  }
  if (draft.option.requires_amount && !/^\d{1,12}(\.\d{1,2})?$/.test(draft.amount.trim())) {
    transitionError.value = 'Enter the paid amount with at most two decimals.';
    return;
  }
  void applyTransition(draft.option, {
    comment: draft.comment,
    reason: draft.reason,
    amount: draft.amount,
  });
}

function transitionClass(tone: ClaimTransitionOption['tone']): string {
  if (tone === 'danger') return 'btn-danger';
  if (tone === 'warning') return 'btn-warning';
  return 'btn-primary';
}

/* ------------------------------------------------------------------------------------------------ sections */

type SectionBRow = {
  line_type: string;
  label: string;
  invoice_no: string;
  invoice_amount: string;
  adj_fees: string;
  place_of_loss: string;
  amount: string;
};

type SectionCRow = {
  line_type: string;
  label: string;
  rate: string;
  days: string;
  amount: string;
};

const sectionEditor = ref<'B' | 'C' | null>(null);
const sectionB = ref<SectionBRow[]>([]);
const sectionC = ref<SectionCRow[]>([]);
const savingSection = ref(false);
const sectionError = ref<string | null>(null);

function blankB(): SectionBRow {
  return { line_type: '', label: '', invoice_no: '', invoice_amount: '', adj_fees: '', place_of_loss: '', amount: '' };
}

function blankC(): SectionCRow {
  return { line_type: '', label: '', rate: '', days: '', amount: '' };
}

function lineToB(line: ClaimLine): SectionBRow {
  return {
    line_type: line.line_type ?? '',
    label: line.label ?? '',
    invoice_no: line.invoice_no ?? '',
    invoice_amount: line.invoice_amount ?? '',
    adj_fees: line.adj_fees ?? '',
    place_of_loss: line.place_of_loss ?? '',
    amount: line.amount,
  };
}

function lineToC(line: ClaimLine): SectionCRow {
  return {
    line_type: line.line_type ?? '',
    label: line.label ?? '',
    rate: line.rate ?? '',
    days: line.days ?? '',
    amount: line.amount,
  };
}

function openSection(section: 'B' | 'C'): void {
  const record = group.value;
  if (!record) return;
  sectionError.value = null;
  if (section === 'B') sectionB.value = record.lines_b.map(lineToB);
  else sectionC.value = record.lines_c.map(lineToC);
  sectionEditor.value = section;
}

function addSectionRow(): void {
  if (sectionEditor.value === 'B') sectionB.value.push(blankB());
  else if (sectionEditor.value === 'C') sectionC.value.push(blankC());
}

function removeSectionRow(index: number): void {
  if (sectionEditor.value === 'B') sectionB.value.splice(index, 1);
  else if (sectionEditor.value === 'C') sectionC.value.splice(index, 1);
}

const amountPattern = /^\d{1,12}(\.\d{1,2})?$/;
const optionalAmountPattern = /^(\d{1,12}(\.\d{1,2})?)?$/;

async function saveSection(): Promise<void> {
  const record = group.value;
  if (!record || !sectionEditor.value) return;
  const section = sectionEditor.value;

  if (section === 'B') {
    const row = sectionB.value.find(
      (entry) =>
        !entry.label.trim() ||
        !amountPattern.test(entry.amount.trim()) ||
        !optionalAmountPattern.test(entry.invoice_amount.trim()) ||
        !optionalAmountPattern.test(entry.adj_fees.trim()),
    );
    if (row) {
      sectionError.value = 'Every Section B row needs a label and a valid claim amount; invoice and fees are optional.';
      return;
    }
  } else {
    const row = sectionC.value.find(
      (entry) =>
        !amountPattern.test(entry.amount.trim()) ||
        !optionalAmountPattern.test(entry.rate.trim()) ||
        !optionalAmountPattern.test(entry.days.trim()),
    );
    if (row) {
      sectionError.value = 'Every Section C row needs a valid amount; rate and days are optional.';
      return;
    }
  }

  savingSection.value = true;
  sectionError.value = null;
  try {
    if (section === 'B') {
      await replaceClaimSectionB(
        record.id,
        sectionB.value.map((entry) => ({
          label: entry.label.trim(),
          amount: entry.amount.trim(),
          ...(entry.line_type.trim() ? { line_type: entry.line_type.trim() } : {}),
          ...(entry.invoice_no.trim() ? { invoice_no: entry.invoice_no.trim() } : {}),
          ...(entry.invoice_amount.trim() ? { invoice_amount: entry.invoice_amount.trim() } : {}),
          ...(entry.adj_fees.trim() ? { adj_fees: entry.adj_fees.trim() } : {}),
          ...(entry.place_of_loss.trim() ? { place_of_loss: entry.place_of_loss.trim() } : {}),
        })),
      );
    } else {
      await replaceClaimSectionC(
        record.id,
        sectionC.value.map((entry) => ({
          amount: entry.amount.trim(),
          ...(entry.line_type.trim() ? { line_type: entry.line_type.trim() } : {}),
          ...(entry.label.trim() ? { label: entry.label.trim() } : {}),
          ...(entry.rate.trim() ? { rate: entry.rate.trim() } : {}),
          ...(entry.days.trim() ? { days: entry.days.trim() } : {}),
        })),
      );
    }
    sectionEditor.value = null;
    await refreshAll();
    toast.push(`Section ${section} saved.`, 'success');
  } catch (caught) {
    sectionError.value =
      caught instanceof ApiError || caught instanceof Error ? caught.message : 'Could not save the section.';
  } finally {
    savingSection.value = false;
  }
}

/* ------------------------------------------------------------------------------------------------ notes */

const noteBody = ref('');
const addingNote = ref(false);
const noteError = ref<string | null>(null);

async function submitNote(): Promise<void> {
  const record = group.value;
  if (!record || !noteBody.value.trim()) return;
  addingNote.value = true;
  noteError.value = null;
  try {
    await addClaimNote(record.id, { body: noteBody.value.trim() });
    noteBody.value = '';
    await queryClient.invalidateQueries({ queryKey: ['claim', record.id] });
    toast.push('Note added.', 'success');
  } catch (caught) {
    noteError.value =
      caught instanceof ApiError || caught instanceof Error ? caught.message : 'Could not add the note.';
  } finally {
    addingNote.value = false;
  }
}

/* ------------------------------------------------------------------------------------------------ receipts */

const receiptDialog = ref(false);
const receiptNo = ref('');
const receiptAmount = ref('');
const receiptPaidAt = ref('');
const receiptNotes = ref('');
const savingReceipt = ref(false);
const receiptError = ref<string | null>(null);

function openReceipt(): void {
  receiptNo.value = '';
  receiptAmount.value = activeReceiptTotal.value;
  const now = new Date();
  const offset = now.getTimezoneOffset() * 60_000;
  receiptPaidAt.value = new Date(now.getTime() - offset).toISOString().slice(0, 16);
  receiptNotes.value = '';
  receiptError.value = null;
  receiptDialog.value = true;
}

async function submitReceipt(): Promise<void> {
  const record = group.value;
  if (!record) return;
  if (!receiptNo.value.trim()) {
    receiptError.value = 'Enter the receipt number.';
    return;
  }
  if (!amountPattern.test(receiptAmount.value.trim())) {
    receiptError.value = 'Enter the receipt amount with at most two decimals.';
    return;
  }
  if (!receiptPaidAt.value) {
    receiptError.value = 'Choose the paid date and time.';
    return;
  }

  savingReceipt.value = true;
  receiptError.value = null;
  try {
    await recordClaimReceipt(record.id, {
      receipt_no: receiptNo.value.trim(),
      amount: receiptAmount.value.trim(),
      paid_at: new Date(receiptPaidAt.value).toISOString(),
      ...(receiptNotes.value.trim() ? { notes: receiptNotes.value.trim() } : {}),
    });
    receiptDialog.value = false;
    await refreshAll();
    toast.push('Receipt recorded.', 'success');
  } catch (caught) {
    receiptError.value =
      caught instanceof ApiError || caught instanceof Error ? caught.message : 'Could not record the receipt.';
  } finally {
    savingReceipt.value = false;
  }
}

const cancelReceiptId = ref<number | null>(null);
const cancelReason = ref('');
const cancellingReceipt = ref(false);
const cancelError = ref<string | null>(null);

function openCancelReceipt(receiptId: number): void {
  cancelReceiptId.value = receiptId;
  cancelReason.value = '';
  cancelError.value = null;
}

async function submitCancelReceipt(): Promise<void> {
  const record = group.value;
  if (!record || cancelReceiptId.value === null) return;
  if (!cancelReason.value.trim()) {
    cancelError.value = 'Enter the cancellation reason.';
    return;
  }

  cancellingReceipt.value = true;
  cancelError.value = null;
  try {
    await cancelClaimReceipt(record.id, cancelReceiptId.value, { cancel_reason: cancelReason.value.trim() });
    cancelReceiptId.value = null;
    await refreshAll();
    toast.push('Receipt cancelled.', 'success');
  } catch (caught) {
    cancelError.value =
      caught instanceof ApiError || caught instanceof Error ? caught.message : 'Could not cancel the receipt.';
  } finally {
    cancellingReceipt.value = false;
  }
}
</script>

<template>
  <AppShell>
    <nav class="breadcrumb" aria-label="Breadcrumb">
      <RouterLink :to="{ name: 'claims' }">Monthly claims</RouterLink>
      <span class="sep">/</span
      ><span>{{ group ? `${claimMonthLabel(group.month)} · ${group.adjuster_name}` : id }}</span>
    </nav>

    <div v-if="isPending" class="state">Loading the claim group…</div>
    <div v-else-if="isError" class="state state-error" role="alert">
      <p>{{ errorMessage }}</p>
      <RouterLink class="btn btn-secondary btn-sm" :to="{ name: 'claims' }">Back to monthly claims</RouterLink>
    </div>

    <template v-else-if="group">
      <header class="claim-head">
        <div>
          <div class="eyebrow">
            <ClaimStatusPill :status="group.status" />
            <span class="reference">{{ group.branch_name ?? 'No branch' }}</span>
          </div>
          <h1>{{ claimMonthLabel(group.month) }}</h1>
          <p class="lede">
            {{ group.adjuster_name }} · {{ formatQuantity(group.line_count) }} line{{
              group.line_count === 1 ? '' : 's'
            }}
            · {{ formatMoney(total) }}
          </p>
        </div>
        <div class="head-side">
          <span class="head-label">Paid</span>
          <span class="head-paid">{{ group.paid_amount ? formatMoney(group.paid_amount) : 'Not paid' }}</span>
        </div>
      </header>

      <section class="actions" aria-label="Claim actions">
        <template v-if="transitions && transitions.length > 0">
          <button
            v-for="option in transitions"
            :key="option.status"
            class="btn"
            :class="transitionClass(option.tone)"
            type="button"
            @click="openTransition(option)"
          >
            {{ option.label }}
          </button>
        </template>
        <p v-else class="muted">No action is available to you at this status.</p>
      </section>

      <section class="facts" aria-label="Claim summary">
        <div class="fact">
          <span class="fact-label">Activated</span>
          <span>{{ formatTimestamp(group.activated_at) }}</span>
        </div>
        <div class="fact">
          <span class="fact-label">Submitted</span>
          <span>{{ formatTimestamp(group.submitted_at) }}</span>
        </div>
        <div class="fact">
          <span class="fact-label">Paid at</span>
          <span>{{ formatTimestamp(group.paid_at) }}</span>
        </div>
        <div class="fact">
          <span class="fact-label">Active receipts</span>
          <span>{{ formatMoney(activeReceiptTotal) }}</span>
        </div>
        <div v-if="group.carried_from_month" class="fact">
          <span class="fact-label">Carried from</span>
          <span>{{ claimMonthLabel(group.carried_from_month) }}</span>
        </div>
        <div class="fact">
          <span class="fact-label">Row version</span>
          <span class="mono">{{ group.row_version }}</span>
        </div>
      </section>

      <p v-if="group.below_minimum" class="minimum-warning" role="status">
        Section A is {{ formatMoney(group.section_a_total) }}, below the
        {{ formatMoney(group.minimum_amount) }} minimum. This is a warning; payroll makes the final decision.
      </p>

      <section class="card" aria-labelledby="section-a-title">
        <header class="card-head">
          <div>
            <h2 id="section-a-title">Section A · Invoiced casefiles</h2>
            <p class="card-sub">
              {{
                group.status === 'DRAFT' || group.status === 'PRE-DRAFT'
                  ? 'Live from casefiles invoiced in this month. Frozen when you submit to your manager.'
                  : 'Frozen when the group was submitted, so a later casefile edit cannot rewrite this month.'
              }}
            </p>
          </div>
          <span class="card-meta">{{ formatQuantity(group.lines_a.length) }} lines</span>
        </header>
        <p v-if="group.lines_a.length === 0" class="empty">No invoiced casefiles for this adjuster and month.</p>
        <div v-else class="table-wrap">
          <table>
            <thead>
              <tr>
                <th scope="col">Casefile</th>
                <th scope="col">Invoice</th>
                <th scope="col">Place of loss</th>
                <th scope="col" class="num">Amount</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="line in group.lines_a" :key="line.id ?? `a-${line.casefile_id}`">
                <td>
                  <RouterLink
                    v-if="line.casefile_id"
                    class="ref-link"
                    :to="{ name: 'casefile', params: { id: String(line.casefile_id) } }"
                  >
                    {{ line.casefile_reference ?? `#${line.casefile_id}` }}
                  </RouterLink>
                  <span v-else>{{ line.casefile_reference ?? '—' }}</span>
                </td>
                <td>{{ line.invoice_no ?? '—' }}</td>
                <td>{{ line.place_of_loss ?? '—' }}</td>
                <td class="num money">{{ formatMoney(line.amount) }}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      <section class="card" aria-labelledby="section-b-title">
        <header class="card-head">
          <div>
            <h2 id="section-b-title">Section B · Follow-up files</h2>
            <p class="card-sub">Manual rows for work that belongs to this claim month but not Section A.</p>
          </div>
          <div class="card-tools">
            <span class="card-meta">{{ formatQuantity(group.lines_b.length) }} lines</span>
            <button v-if="canEditSections" class="btn btn-secondary btn-sm" type="button" @click="openSection('B')">
              Edit
            </button>
          </div>
        </header>
        <p v-if="group.lines_b.length === 0" class="empty">No follow-up rows.</p>
        <div v-else class="table-wrap">
          <table>
            <thead>
              <tr>
                <th scope="col">Label</th>
                <th scope="col">Type</th>
                <th scope="col">Invoice</th>
                <th scope="col">Place of loss</th>
                <th scope="col" class="num">Invoice amount</th>
                <th scope="col" class="num">Claim</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="line in group.lines_b" :key="line.id ?? `b-${line.label}`">
                <td>{{ line.label ?? '—' }}</td>
                <td>{{ line.line_type ?? '—' }}</td>
                <td>{{ line.invoice_no ?? '—' }}</td>
                <td>{{ line.place_of_loss ?? '—' }}</td>
                <td class="num money">{{ line.invoice_amount ? formatMoney(line.invoice_amount) : '—' }}</td>
                <td class="num money">{{ formatMoney(line.amount) }}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      <section class="card" aria-labelledby="section-c-title">
        <header class="card-head">
          <div>
            <h2 id="section-c-title">Section C · Other claims</h2>
            <p class="card-sub">Accommodation, parking, handphone and other specified costs.</p>
          </div>
          <div class="card-tools">
            <span class="card-meta">{{ formatQuantity(group.lines_c.length) }} lines</span>
            <button v-if="canEditSections" class="btn btn-secondary btn-sm" type="button" @click="openSection('C')">
              Edit
            </button>
          </div>
        </header>
        <p v-if="group.lines_c.length === 0" class="empty">No other claims.</p>
        <div v-else class="table-wrap">
          <table>
            <thead>
              <tr>
                <th scope="col">Type</th>
                <th scope="col">Label</th>
                <th scope="col" class="num">Rate</th>
                <th scope="col" class="num">Days</th>
                <th scope="col" class="num">Amount</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="line in group.lines_c" :key="line.id ?? `c-${line.label}`">
                <td>{{ line.line_type ?? '—' }}</td>
                <td>{{ line.label ?? '—' }}</td>
                <td class="num money">{{ line.rate ? formatMoney(line.rate) : '—' }}</td>
                <td class="num">{{ line.days ?? '—' }}</td>
                <td class="num money">{{ formatMoney(line.amount) }}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      <section class="card" aria-labelledby="receipts-title">
        <header class="card-head">
          <div>
            <h2 id="receipts-title">Payment receipts</h2>
            <p class="card-sub">A receipt is created when the group is marked paid; payroll may add or cancel one.</p>
          </div>
          <button v-if="canPay" class="btn btn-secondary btn-sm" type="button" @click="openReceipt">
            Record receipt
          </button>
        </header>
        <p v-if="group.receipts.length === 0" class="empty">No receipt yet.</p>
        <div v-else class="table-wrap">
          <table>
            <thead>
              <tr>
                <th scope="col">Receipt</th>
                <th scope="col">Paid at</th>
                <th scope="col">By</th>
                <th scope="col">Status</th>
                <th scope="col" class="num">Amount</th>
                <th scope="col"><span class="visually-hidden">Action</span></th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="receipt in group.receipts" :key="receipt.id">
                <td class="mono">{{ receipt.receipt_no }}</td>
                <td>{{ formatTimestamp(receipt.paid_at) }}</td>
                <td>{{ receipt.paid_by_name }}</td>
                <td>
                  <span class="receipt-status" :class="{ cancelled: receipt.status === 'CANCELLED' }">
                    {{ receipt.status === 'ACTIVE' ? 'Active' : 'Cancelled' }}
                  </span>
                  <span v-if="receipt.cancel_reason" class="quiet"> · {{ receipt.cancel_reason }}</span>
                </td>
                <td class="num money">{{ formatMoney(receipt.amount) }}</td>
                <td class="num">
                  <button
                    v-if="canPay && receipt.status === 'ACTIVE'"
                    class="btn btn-secondary btn-sm"
                    type="button"
                    @click="openCancelReceipt(receipt.id)"
                  >
                    Cancel
                  </button>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      <div class="two-column">
        <section class="card" aria-labelledby="notes-title">
          <header class="card-head">
            <div>
              <h2 id="notes-title">Notes</h2>
              <p class="card-sub">Visible to everyone who can see this group.</p>
            </div>
          </header>
          <ol v-if="group.notes.length > 0" class="notes">
            <li v-for="note in group.notes" :key="note.id">
              <p>{{ note.body }}</p>
              <span class="quiet">{{ note.user_name }} · {{ formatTimestamp(note.created_at) }}</span>
            </li>
          </ol>
          <p v-else class="empty">No notes yet.</p>
          <div class="note-form">
            <textarea v-model="noteBody" rows="3" placeholder="Add a note for the manager or payroll…" />
            <div class="note-actions">
              <span v-if="noteError" class="error" role="alert">{{ noteError }}</span>
              <button
                class="btn btn-secondary btn-sm"
                type="button"
                :disabled="addingNote || !noteBody.trim()"
                @click="submitNote"
              >
                {{ addingNote ? 'Adding…' : 'Add note' }}
              </button>
            </div>
          </div>
        </section>

        <section class="card" aria-labelledby="activity-title">
          <header class="card-head">
            <div>
              <h2 id="activity-title">Activity</h2>
              <p class="card-sub">Every status change, section edit, note and receipt.</p>
            </div>
          </header>
          <ol v-if="group.events.length > 0" class="activity">
            <li v-for="event in group.events" :key="event.id">
              <span class="event-dot" aria-hidden="true" />
              <div>
                <p>
                  {{ claimEventLabel(event.event_code) }}
                  <span v-if="claimEventDetail(event.payload)" class="event-detail">
                    · {{ claimEventDetail(event.payload) }}
                  </span>
                </p>
                <span class="quiet">
                  {{ event.actor_name ?? 'System' }} · {{ formatTimestamp(event.occurred_at) }}
                </span>
              </div>
            </li>
          </ol>
          <p v-else class="empty">No activity recorded.</p>
        </section>
      </div>
    </template>

    <AppDialog
      v-if="transitionDraft"
      :title="transitionDraft.option.label"
      tone="warning"
      @close="transitionDraft = null"
    >
      <div class="dialog-fields">
        <label v-if="transitionDraft.option.requires_comment" class="field">
          <span>Reason</span>
          <textarea v-model="transitionDraft.comment" rows="3" placeholder="Explain the query or rejection." />
        </label>
        <label v-if="transitionDraft.option.requires_reason" class="field">
          <span>Override reason</span>
          <textarea v-model="transitionDraft.reason" rows="3" placeholder="Why are you forcing this step?" />
          <small>Your permission, reason and the status change are recorded in the audit trail.</small>
        </label>
        <label v-if="transitionDraft.option.requires_amount" class="field">
          <span>Paid amount</span>
          <input v-model="transitionDraft.amount" class="input" inputmode="decimal" />
          <small>A receipt is created for this amount when the group is marked paid.</small>
        </label>
        <p v-if="transitionError" class="error" role="alert">{{ transitionError }}</p>
      </div>
      <template #footer>
        <button class="btn btn-secondary" type="button" :disabled="applying" @click="transitionDraft = null">
          Cancel
        </button>
        <button class="btn btn-primary" type="button" :disabled="applying" @click="submitTransition">
          {{ applying ? 'Saving…' : transitionDraft.option.label }}
        </button>
      </template>
    </AppDialog>

    <AppDialog
      v-if="sectionEditor"
      :title="`Section ${sectionEditor}`"
      subtitle="Changes are only possible while the group is a draft."
      wide
      @close="sectionEditor = null"
    >
      <div class="rows-editor">
        <table v-if="sectionEditor === 'B'">
          <thead>
            <tr>
              <th scope="col">Label</th>
              <th scope="col">Type</th>
              <th scope="col">Invoice</th>
              <th scope="col">Invoice amount</th>
              <th scope="col">Place of loss</th>
              <th scope="col">Claim</th>
              <th scope="col"><span class="visually-hidden">Remove</span></th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="(row, index) in sectionB" :key="index">
              <td><input v-model="row.label" aria-label="Label" /></td>
              <td><input v-model="row.line_type" aria-label="Type" /></td>
              <td><input v-model="row.invoice_no" aria-label="Invoice number" /></td>
              <td><input v-model="row.invoice_amount" aria-label="Invoice amount" inputmode="decimal" /></td>
              <td><input v-model="row.place_of_loss" aria-label="Place of loss" /></td>
              <td><input v-model="row.amount" aria-label="Claim amount" inputmode="decimal" /></td>
              <td>
                <button class="icon-button" type="button" aria-label="Remove row" @click="removeSectionRow(index)">
                  ×
                </button>
              </td>
            </tr>
          </tbody>
        </table>

        <table v-else>
          <thead>
            <tr>
              <th scope="col">Type</th>
              <th scope="col">Label / specify</th>
              <th scope="col">Rate</th>
              <th scope="col">Days</th>
              <th scope="col">Amount</th>
              <th scope="col"><span class="visually-hidden">Remove</span></th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="(row, index) in sectionC" :key="index">
              <td><input v-model="row.line_type" aria-label="Type" /></td>
              <td><input v-model="row.label" aria-label="Label" /></td>
              <td><input v-model="row.rate" aria-label="Rate" inputmode="decimal" /></td>
              <td><input v-model="row.days" aria-label="Days" inputmode="decimal" /></td>
              <td><input v-model="row.amount" aria-label="Amount" inputmode="decimal" /></td>
              <td>
                <button class="icon-button" type="button" aria-label="Remove row" @click="removeSectionRow(index)">
                  ×
                </button>
              </td>
            </tr>
          </tbody>
        </table>

        <div class="editor-actions">
          <button class="btn btn-secondary btn-sm" type="button" @click="addSectionRow">Add row</button>
          <span class="quiet">Amounts use at most two decimals.</span>
        </div>
        <p v-if="sectionError" class="error" role="alert">{{ sectionError }}</p>
      </div>
      <template #footer>
        <button class="btn btn-secondary" type="button" :disabled="savingSection" @click="sectionEditor = null">
          Cancel
        </button>
        <button class="btn btn-primary" type="button" :disabled="savingSection" @click="saveSection">
          {{ savingSection ? 'Saving…' : `Save Section ${sectionEditor}` }}
        </button>
      </template>
    </AppDialog>

    <AppDialog v-if="receiptDialog" title="Record receipt" tone="success" @close="receiptDialog = false">
      <div class="dialog-fields">
        <label class="field">
          <span>Receipt number</span>
          <input v-model="receiptNo" class="input" placeholder="RCP-2026-00001" />
        </label>
        <label class="field">
          <span>Amount</span>
          <input v-model="receiptAmount" class="input" inputmode="decimal" />
        </label>
        <label class="field">
          <span>Paid at</span>
          <input v-model="receiptPaidAt" class="input" type="datetime-local" />
        </label>
        <label class="field">
          <span>Notes (optional)</span>
          <textarea v-model="receiptNotes" rows="2" />
        </label>
        <p v-if="receiptError" class="error" role="alert">{{ receiptError }}</p>
      </div>
      <template #footer>
        <button class="btn btn-secondary" type="button" :disabled="savingReceipt" @click="receiptDialog = false">
          Cancel
        </button>
        <button class="btn btn-primary" type="button" :disabled="savingReceipt" @click="submitReceipt">
          {{ savingReceipt ? 'Saving…' : 'Record receipt' }}
        </button>
      </template>
    </AppDialog>

    <AppDialog v-if="cancelReceiptId !== null" title="Cancel receipt" tone="danger" @close="cancelReceiptId = null">
      <div class="dialog-fields">
        <label class="field">
          <span>Cancellation reason</span>
          <textarea v-model="cancelReason" rows="3" placeholder="Why is this receipt being cancelled?" />
        </label>
        <p v-if="cancelError" class="error" role="alert">{{ cancelError }}</p>
      </div>
      <template #footer>
        <button class="btn btn-secondary" type="button" :disabled="cancellingReceipt" @click="cancelReceiptId = null">
          Keep receipt
        </button>
        <button class="btn btn-danger" type="button" :disabled="cancellingReceipt" @click="submitCancelReceipt">
          {{ cancellingReceipt ? 'Cancelling…' : 'Cancel receipt' }}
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

.claim-head {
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
}

.reference {
  color: var(--color-ash-gray);
  font-size: var(--text-date);
}

h1 {
  margin: 0;
  color: var(--color-ink);
  font-size: 32px;
  font-weight: var(--weight-w550);
  letter-spacing: -0.03em;
}

.lede {
  margin: 6px 0 0;
  color: var(--color-graphite);
  font-size: var(--text-body);
}

.head-side {
  display: grid;
  justify-items: end;
  gap: 2px;
}

.head-label {
  color: var(--color-ash-gray);
  font-size: 10px;
  letter-spacing: 0.05em;
  text-transform: uppercase;
}

.head-paid {
  color: var(--color-ink);
  font-family: var(--font-mono);
  font-size: 20px;
  font-weight: var(--weight-w550);
}

.actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  margin-bottom: var(--space-16);
  padding: 12px;
  border: 1px solid var(--color-hairline);
  border-radius: var(--radius-card);
  background: var(--color-mist-panel);
}

.facts {
  display: grid;
  grid-template-columns: repeat(6, minmax(0, 1fr));
  gap: 10px;
  margin-bottom: var(--space-16);
}

.fact {
  display: grid;
  gap: 3px;
  padding: 12px 14px;
  border: 1px solid var(--color-hairline);
  border-radius: var(--radius-card);
  background: var(--color-paper);
  color: var(--color-ink);
  font-size: var(--text-date);
}

.fact-label {
  color: var(--color-ash-gray);
  font-size: 10px;
  letter-spacing: 0.04em;
  text-transform: uppercase;
}

.minimum-warning {
  margin: 0 0 var(--space-16);
  padding: 10px 14px;
  border: 1px solid var(--color-warning);
  border-radius: var(--radius-card);
  background: var(--color-warning-wash);
  color: var(--color-warning-strong);
  font-size: var(--text-date);
  line-height: 1.45;
}

.card {
  margin-bottom: var(--space-16);
  overflow: hidden;
  border: 1px solid var(--color-hairline);
  border-radius: var(--radius-card);
  background: var(--color-paper);
}

.card-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: var(--space-16);
  padding: 14px 18px;
  border-bottom: 1px solid var(--color-hairline);
}

.card-head h2 {
  margin: 0;
  color: var(--color-ink);
  font-size: 15px;
  font-weight: var(--weight-w550);
}

.card-sub {
  margin: 4px 0 0;
  color: var(--color-ash-gray);
  font-size: var(--text-date);
  line-height: 1.45;
}

.card-meta {
  color: var(--color-ash-gray);
  font-size: var(--text-date);
  white-space: nowrap;
}

.card-tools {
  display: flex;
  align-items: center;
  gap: 10px;
  flex: none;
}

.table-wrap {
  overflow-x: auto;
}

table {
  width: 100%;
  border-collapse: collapse;
  font-size: var(--text-date);
}

th {
  padding: 9px 14px;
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
  padding: 10px 14px;
  border-bottom: 1px solid var(--color-hairline);
  color: var(--color-ink);
  vertical-align: middle;
}

tbody tr:last-child td {
  border-bottom: 0;
}

.num {
  text-align: right;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

.money,
.mono {
  font-family: var(--font-mono);
}

.ref-link {
  color: var(--color-primary);
  font-family: var(--font-mono);
  font-size: 11px;
  text-decoration: none;
}

.ref-link:hover {
  text-decoration: underline;
}

.empty {
  margin: 0;
  padding: 20px 18px;
  color: var(--color-ash-gray);
  font-size: var(--text-date);
}

.receipt-status {
  color: var(--color-success);
  font-weight: var(--weight-medium);
}

.receipt-status.cancelled {
  color: var(--color-danger-strong);
}

.two-column {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
  gap: var(--space-16);
}

.notes,
.activity {
  display: grid;
  gap: 0;
  margin: 0;
  padding: 0;
  list-style: none;
}

.notes li,
.activity li {
  display: flex;
  gap: 10px;
  padding: 12px 18px;
  border-bottom: 1px solid var(--color-hairline);
}

.notes li:last-child,
.activity li:last-child {
  border-bottom: 0;
}

.notes p,
.activity p {
  margin: 0 0 3px;
  color: var(--color-ink);
  font-size: var(--text-date);
  line-height: 1.5;
}

.event-dot {
  width: 6px;
  height: 6px;
  flex: none;
  margin-top: 6px;
  border-radius: 50%;
  background: var(--color-primary);
}

.event-detail {
  color: var(--color-graphite);
}

.note-form {
  padding: 12px 18px;
  border-top: 1px solid var(--color-hairline);
  background: var(--color-mist-panel);
}

.note-form textarea,
.dialog-fields textarea,
.dialog-fields input,
.rows-editor input {
  width: 100%;
  box-sizing: border-box;
  padding: 8px 9px;
  border: 1px solid var(--color-hairline);
  border-radius: var(--radius-inner);
  background: var(--color-paper);
  color: var(--color-ink);
  font: inherit;
  font-size: var(--text-date);
}

.note-form textarea:focus,
.dialog-fields textarea:focus,
.dialog-fields input:focus,
.rows-editor input:focus {
  outline: 2px solid var(--color-info-wash);
  border-color: var(--color-primary);
}

.note-actions {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 12px;
  margin-top: 8px;
}

.quiet {
  color: var(--color-ash-gray);
  font-size: 11px;
}

.muted {
  margin: 0;
  color: var(--color-ash-gray);
  font-size: var(--text-date);
}

.dialog-fields {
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

.field small {
  color: var(--color-ash-gray);
  font-weight: 400;
  line-height: 1.45;
}

.rows-editor {
  display: grid;
  gap: 12px;
}

.rows-editor table {
  table-layout: fixed;
}

.rows-editor th,
.rows-editor td {
  padding: 6px;
}

.rows-editor input {
  min-width: 0;
}

.icon-button {
  width: 24px;
  height: 24px;
  border: 0;
  border-radius: var(--radius-nav);
  background: var(--color-danger-wash);
  color: var(--color-danger-strong);
  font-size: 15px;
  line-height: 1;
  cursor: pointer;
}

.editor-actions {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}

.error {
  margin: 0;
  color: var(--color-danger-strong);
  font-size: var(--text-date);
}

.state {
  padding: 28px 20px;
  color: var(--color-graphite);
  text-align: center;
}

.state-error {
  color: var(--color-danger-strong);
}

.btn-warning {
  background: var(--color-warning-wash);
  color: var(--color-warning-strong);
  box-shadow: inset 0 0 0 1px var(--color-warning);
}

.btn-danger {
  background: var(--color-danger-strong);
  color: var(--color-paper);
}

@media (max-width: 1000px) {
  .facts {
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }

  .two-column {
    grid-template-columns: minmax(0, 1fr);
  }
}

@media (max-width: 640px) {
  .claim-head {
    align-items: flex-start;
    flex-direction: column;
  }

  .head-side {
    justify-items: start;
  }

  .facts {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}
</style>
