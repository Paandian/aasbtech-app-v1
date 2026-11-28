<script setup lang="ts">
import { reactive, ref } from 'vue';

import { ApiError } from '../api/client';
import { replaceClaimSectionCFull } from '../api/claims';
import { formatMoney } from '../lib/format';
import AppDialog from './AppDialog.vue';

import type { ClaimGroupDetail } from '@aasb/contracts';

const props = defineProps<{ group: ClaimGroupDetail }>();
const emit = defineEmits<{ close: []; saved: [] }>();

const TYPES = [
  { value: 'ACCOMODATION', label: 'Accommodation' },
  { value: 'HANDPHONE', label: 'Handphone bill' },
  { value: 'PARKING', label: 'Monthly parking' },
  { value: 'SPECIFY', label: 'Please specify' },
  { value: 'ADVANCE', label: '(Less) travelling advance' },
  { value: 'DYNAMIC', label: 'Other expense' },
] as const;

type Row = {
  line_type: string;
  label: string;
  rate: string;
  days: string;
  amount: string;
};

function normalizedType(value: string | null): string {
  const code = (value ?? '').toLowerCase();
  if (code.startsWith('accom')) return 'ACCOMODATION';
  if (code.startsWith('handphone')) return 'HANDPHONE';
  if (code.startsWith('parking')) return 'PARKING';
  if (code.startsWith('specify')) return 'SPECIFY';
  if (code.startsWith('advance')) return 'ADVANCE';
  return 'DYNAMIC';
}

const rows = reactive<Row[]>(
  props.group.lines_c.map((line) => ({
    line_type: normalizedType(line.line_type),
    label: line.label ?? '',
    rate: line.rate ?? '',
    days: line.days ?? '',
    amount: Math.abs(Number(line.amount)).toFixed(2),
  })),
);

function addRow(): void {
  rows.push({ line_type: 'DYNAMIC', label: '', rate: '', days: '', amount: '0.00' });
}

function removeRow(index: number): void {
  rows.splice(index, 1);
}

function signedAmount(row: Row): number {
  const value = Number(row.amount) || 0;
  return row.line_type === 'ADVANCE' ? -Math.abs(value) : Math.abs(value);
}

function total(): string {
  return rows.reduce((sum, row) => sum + signedAmount(row), 0).toFixed(2);
}

const saving = ref(false);
const error = ref<string | null>(null);
const amountPattern = /^\d{1,12}(\.\d{1,2})?$/;
const optionalAmountPattern = /^(\d{1,12}(\.\d{1,2})?)?$/;

async function save(): Promise<void> {
  const invalid = rows.find(
    (row) =>
      !amountPattern.test(row.amount.trim()) ||
      !optionalAmountPattern.test(row.rate.trim()) ||
      !optionalAmountPattern.test(row.days.trim()),
  );
  if (invalid) {
    error.value = 'Enter valid amounts (at most two decimals); rate and days are optional.';
    return;
  }

  saving.value = true;
  error.value = null;
  try {
    await replaceClaimSectionCFull(
      props.group.id,
      rows.map((row) => ({
        line_type: row.line_type,
        amount: signedAmount(row).toFixed(2),
        ...(row.label.trim() ? { label: row.label.trim() } : {}),
        ...(row.rate.trim() ? { rate: row.rate.trim() } : {}),
        ...(row.days.trim() ? { days: row.days.trim() } : {}),
      })),
    );
    emit('saved');
    emit('close');
  } catch (caught) {
    error.value = caught instanceof ApiError || caught instanceof Error ? caught.message : 'Could not save Section C.';
  } finally {
    saving.value = false;
  }
}
</script>

<template>
  <AppDialog
    title="Section C - miscellaneous claims"
    subtitle="Accommodation, handphone, parking, specified expenses and the travel advance deduction."
    wide
    @close="emit('close')"
  >
    <div class="editor">
      <table>
        <thead>
          <tr>
            <th scope="col">Type</th>
            <th scope="col">Description</th>
            <th scope="col">Rate</th>
            <th scope="col">Days</th>
            <th scope="col">Amount</th>
            <th scope="col"><span class="visually-hidden">Remove</span></th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="(row, index) in rows" :key="index">
            <td>
              <select v-model="row.line_type" aria-label="Expense type">
                <option v-for="type in TYPES" :key="type.value" :value="type.value">{{ type.label }}</option>
              </select>
            </td>
            <td><input v-model="row.label" aria-label="Description" placeholder="Description or specify" /></td>
            <td><input v-model="row.rate" aria-label="Rate" inputmode="decimal" /></td>
            <td><input v-model="row.days" aria-label="Days" inputmode="decimal" /></td>
            <td><input v-model="row.amount" aria-label="Amount" inputmode="decimal" /></td>
            <td>
              <button class="icon-button" type="button" aria-label="Remove row" @click="removeRow(index)">×</button>
            </td>
          </tr>
        </tbody>
      </table>

      <p v-if="rows.length === 0" class="empty">No Section C rows.</p>
      <div class="footer-row">
        <button class="btn btn-secondary btn-sm" type="button" @click="addRow">Add row</button>
        <span class="running-total">Section C total {{ formatMoney(total()) }}</span>
      </div>
      <p class="hint">
        Accommodation is rate × days. Enter the travel advance as a positive amount; it is subtracted from the total.
      </p>
      <p v-if="error" class="error" role="alert">{{ error }}</p>
    </div>
    <template #footer>
      <button class="btn btn-secondary" type="button" :disabled="saving" @click="emit('close')">Cancel</button>
      <button class="btn btn-primary" type="button" :disabled="saving" @click="save">
        {{ saving ? 'Saving…' : 'Save Section C' }}
      </button>
    </template>
  </AppDialog>
</template>

<style scoped>
.editor {
  display: grid;
  gap: 12px;
}

table {
  width: 100%;
  border-collapse: collapse;
  font-size: 11px;
}

th {
  padding: 7px 6px;
  border-bottom: 1px solid var(--color-hairline);
  background: var(--color-mist-panel);
  color: var(--color-ash-gray);
  font-size: 9px;
  font-weight: var(--weight-medium);
  letter-spacing: 0.04em;
  text-align: left;
  text-transform: uppercase;
}

td {
  padding: 5px 6px;
  border-bottom: 1px solid var(--color-hairline);
}

input,
select {
  width: 100%;
  min-width: 0;
  padding: 6px 7px;
  border: 1px solid var(--color-hairline);
  border-radius: var(--radius-inner);
  background: var(--color-paper);
  color: var(--color-ink);
  font: inherit;
  font-size: 11px;
}

tr td:nth-child(3) input,
tr td:nth-child(4) input,
tr td:nth-child(5) input {
  text-align: right;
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

.footer-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}

.running-total {
  color: var(--color-ink);
  font-family: var(--font-mono);
  font-size: 12px;
  font-weight: var(--weight-medium);
}

.hint,
.empty {
  margin: 0;
  color: var(--color-ash-gray);
  font-size: 10px;
  line-height: 1.5;
}

.error {
  margin: 0;
  color: var(--color-danger-strong);
  font-size: var(--text-date);
}
</style>
