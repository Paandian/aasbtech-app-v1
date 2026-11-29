<script setup lang="ts">
import { reactive, ref } from 'vue';

import { ApiError } from '../api/client';
import { lookupClaimCasefile, replaceClaimSectionBFull } from '../api/claims';
import { formatAmount } from '../lib/format';
import AppDialog from './AppDialog.vue';

import type { ClaimCasefileLookup, ClaimGroupDetail } from '@aasb/contracts';

const props = defineProps<{ group: ClaimGroupDetail }>();
const emit = defineEmits<{ close: []; saved: [] }>();

const COMPONENTS = [
  { key: 'trav_mileage', label: 'Travel' },
  { key: 'additional', label: 'Add.' },
  { key: 'sd_stamps', label: 'SD & stamps' },
  { key: 'medical_report', label: 'Medical' },
  { key: 'police_doc', label: 'Police' },
  { key: 'jpj_doc', label: 'JPJ' },
  { key: 'misc', label: 'Misc' },
  { key: 'typing', label: 'Typing' },
] as const;

type ComponentKey = (typeof COMPONENTS)[number]['key'];

type Row = {
  casefile_id: string;
  lookup: ClaimCasefileLookup | null;
  lookupBusy: boolean;
  lookupError: string | null;
  values: Record<ComponentKey, string>;
};

function zeroValues(): Record<ComponentKey, string> {
  return {
    trav_mileage: '0.00',
    additional: '0.00',
    sd_stamps: '0.00',
    medical_report: '0.00',
    police_doc: '0.00',
    jpj_doc: '0.00',
    misc: '0.00',
    typing: '0.00',
  };
}

function lineLookup(line: ClaimGroupDetail['lines_b'][number]): ClaimCasefileLookup | null {
  if (line.casefile_id === null) return null;
  return {
    casefile_id: line.casefile_id,
    casefile_reference: line.casefile_reference ?? `#${String(line.casefile_id)}`,
    claim_type: line.claim_type,
    file_no: line.file_no,
    vehicle_no: line.vehicle_no,
    insurer_name: line.insurer_name,
    invoice_no: line.invoice_no,
    invoice_amount: line.invoice_amount,
    adj_fees: line.adj_fees,
    place_of_loss: line.place_of_loss,
    existing_group_id: line.original_group_id,
    existing_month: null,
  };
}

const rows = reactive<Row[]>(
  props.group.lines_b.map((line) => ({
    casefile_id: line.casefile_id === null ? '' : String(line.casefile_id),
    lookup: lineLookup(line),
    lookupBusy: false,
    lookupError: null,
    values: {
      trav_mileage: line.trav_mileage,
      additional: line.additional,
      sd_stamps: line.sd_stamps,
      medical_report: line.medical_report,
      police_doc: line.police_doc,
      jpj_doc: line.jpj_doc,
      misc: line.misc,
      typing: line.typing,
    },
  })),
);

function addRow(): void {
  rows.push({ casefile_id: '', lookup: null, lookupBusy: false, lookupError: null, values: zeroValues() });
}

function removeRow(index: number): void {
  rows.splice(index, 1);
}

async function lookupRow(row: Row): Promise<void> {
  const value = Number(row.casefile_id);
  if (!Number.isSafeInteger(value) || value <= 0) {
    row.lookupError = 'Enter a positive casefile id.';
    return;
  }

  row.lookupBusy = true;
  row.lookupError = null;
  try {
    row.lookup = await lookupClaimCasefile(value);
  } catch (caught) {
    row.lookup = null;
    row.lookupError =
      caught instanceof ApiError || caught instanceof Error ? caught.message : 'Could not look up the casefile.';
  } finally {
    row.lookupBusy = false;
  }
}

function total(row: Row): string {
  let sum = 0;
  for (const component of COMPONENTS) sum += Number(row.values[component.key]) || 0;
  return sum.toFixed(2);
}

function sharedWithOtherClaim(row: Row): boolean {
  return (
    row.lookup !== null && row.lookup.existing_group_id !== null && row.lookup.existing_group_id !== props.group.id
  );
}

const saving = ref(false);
const error = ref<string | null>(null);
const amountPattern = /^\d{1,12}(\.\d{1,2})?$/;

async function save(): Promise<void> {
  const active = rows.filter((row) => row.casefile_id.trim() !== '');
  if (active.length === 0) {
    error.value = 'Add at least one casefile, or cancel.';
    return;
  }
  const invalid = active.find(
    (row) => !row.lookup || COMPONENTS.some((component) => !amountPattern.test(row.values[component.key].trim())),
  );
  if (invalid) {
    error.value = 'Look up every casefile and enter a valid amount for all eight components.';
    return;
  }

  saving.value = true;
  error.value = null;
  try {
    await replaceClaimSectionBFull(
      props.group.id,
      active.map((row) => ({
        casefile_id: Number(row.casefile_id),
        trav_mileage: row.values.trav_mileage.trim(),
        additional: row.values.additional.trim(),
        sd_stamps: row.values.sd_stamps.trim(),
        medical_report: row.values.medical_report.trim(),
        police_doc: row.values.police_doc.trim(),
        jpj_doc: row.values.jpj_doc.trim(),
        misc: row.values.misc.trim(),
        typing: row.values.typing.trim(),
      })),
    );
    emit('saved');
    emit('close');
  } catch (caught) {
    error.value = caught instanceof ApiError || caught instanceof Error ? caught.message : 'Could not save Section B.';
  } finally {
    saving.value = false;
  }
}
</script>

<template>
  <AppDialog
    title="Section B - follow-up / shared files"
    subtitle="Look up a casefile, then enter the eight amounts for the additional work. The reference fields are copied."
    xl
    @close="emit('close')"
  >
    <div class="editor">
      <div v-for="(row, index) in rows" :key="index" class="row-card">
        <div class="lookup">
          <label class="field">
            <span>Casefile id</span>
            <input
              v-model="row.casefile_id"
              inputmode="numeric"
              placeholder="e.g. 192938"
              @keyup.enter="lookupRow(row)"
            />
          </label>
          <button class="btn btn-secondary btn-sm" type="button" :disabled="row.lookupBusy" @click="lookupRow(row)">
            {{ row.lookupBusy ? 'Looking up…' : 'Look up' }}
          </button>
          <button class="btn btn-link remove" type="button" aria-label="Remove row" @click="removeRow(index)">
            Remove
          </button>
        </div>

        <p v-if="row.lookupError" class="error" role="alert">{{ row.lookupError }}</p>

        <div v-if="row.lookup" class="reference">
          <span
            ><strong>{{ row.lookup.casefile_reference }}</strong></span
          >
          <span>{{ row.lookup.claim_type ?? '—' }}</span>
          <span>{{ (row.lookup.vehicle_no ?? '—').toUpperCase() }}</span>
          <span>{{ row.lookup.insurer_name ?? '—' }}</span>
          <span>Invoice {{ row.lookup.invoice_no ?? '—' }}</span>
          <span>Inv. {{ row.lookup.invoice_amount ? formatAmount(row.lookup.invoice_amount) : '—' }}</span>
          <span>Adj. {{ row.lookup.adj_fees ? formatAmount(row.lookup.adj_fees) : '—' }}</span>
          <span>{{ row.lookup.place_of_loss ?? '—' }}</span>
        </div>

        <p v-if="sharedWithOtherClaim(row)" class="shared">
          This casefile is already in claim #{{ row.lookup?.existing_group_id }}. It will be linked as a
          shared/additional claim.
        </p>

        <div class="amounts">
          <label v-for="component in COMPONENTS" :key="component.key" class="amount">
            <span>{{ component.label }}</span>
            <input v-model="row.values[component.key]" inputmode="decimal" />
          </label>
          <span class="row-total">Total {{ formatAmount(total(row)) }}</span>
        </div>
      </div>

      <button class="btn btn-secondary btn-sm add" type="button" @click="addRow">Add casefile</button>
      <p v-if="error" class="error" role="alert">{{ error }}</p>
    </div>
    <template #footer>
      <button class="btn btn-secondary" type="button" :disabled="saving" @click="emit('close')">Cancel</button>
      <button class="btn btn-primary" type="button" :disabled="saving" @click="save">
        {{ saving ? 'Saving…' : 'Save Section B' }}
      </button>
    </template>
  </AppDialog>
</template>

<style scoped>
.editor {
  display: grid;
  gap: 12px;
}

.row-card {
  display: grid;
  gap: 9px;
  padding: 12px;
  border: 1px solid var(--color-hairline);
  border-radius: var(--radius-card);
  background: var(--color-mist-panel);
}

.lookup {
  display: flex;
  align-items: flex-end;
  gap: 8px;
}

.field {
  display: grid;
  gap: 4px;
  color: var(--color-graphite);
  font-size: 10px;
  font-weight: var(--weight-medium);
  letter-spacing: 0.04em;
  text-transform: uppercase;
}

.field input {
  width: 140px;
  height: 30px;
  padding: 0 8px;
  border: 1px solid var(--color-hairline);
  border-radius: var(--radius-inner);
  background: var(--color-paper);
  color: var(--color-ink);
  font: inherit;
  font-size: var(--text-date);
  text-transform: none;
}

.remove {
  margin-left: auto;
  color: var(--color-danger-strong);
}

.reference {
  display: flex;
  flex-wrap: wrap;
  gap: 6px 14px;
  color: var(--color-graphite);
  font-size: 10px;
}

.reference strong {
  color: var(--color-ink);
  font-family: var(--font-mono);
}

.shared {
  margin: 0;
  padding: 6px 8px;
  border-radius: var(--radius-inner);
  background: var(--color-warning-wash);
  color: var(--color-warning-strong);
  font-size: 10px;
}

.amounts {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-end;
  gap: 8px;
}

.amount {
  display: grid;
  gap: 3px;
  color: var(--color-ash-gray);
  font-size: 9px;
  font-weight: var(--weight-medium);
  letter-spacing: 0.04em;
  text-transform: uppercase;
}

.amount input {
  width: 76px;
  height: 28px;
  padding: 0 7px;
  border: 1px solid var(--color-hairline);
  border-radius: var(--radius-inner);
  background: var(--color-paper);
  color: var(--color-ink);
  font: inherit;
  font-size: 11px;
  text-align: right;
}

.row-total {
  margin-left: auto;
  color: var(--color-ink);
  font-family: var(--font-mono);
  font-size: 12px;
  font-weight: var(--weight-medium);
}

.add {
  justify-self: start;
}

.error {
  margin: 0;
  color: var(--color-danger-strong);
  font-size: var(--text-date);
}
</style>
