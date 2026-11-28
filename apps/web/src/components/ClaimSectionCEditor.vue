<script setup lang="ts">
import { computed, reactive, ref } from 'vue';

import { ApiError } from '../api/client';
import { replaceClaimSectionCFull } from '../api/claims';
import { formatMoney } from '../lib/format';
import AppDialog from './AppDialog.vue';

import type { ClaimGroupDetail } from '@aasb/contracts';

const props = defineProps<{ group: ClaimGroupDetail }>();
const emit = defineEmits<{ close: []; saved: [] }>();

/** The V3 "please specify" list. The permanent rows stay outside this list. */
const SPECIFY_OPTIONS = [
  'Accommodation',
  'Car rental',
  'Cleaner services',
  'Courier service',
  'Flight ticket',
  'Internet bill',
  'Marketing expense',
  'Monthly parking fees',
  'Stationeries',
  'Toll',
  'Up keep computer',
  'Up keep office',
  'Misc',
] as const;

type RowType = 'ACCOMODATION' | 'HANDPHONE' | 'PARKING' | 'ADVANCE' | 'SPECIFY';

type Row = {
  key: string;
  line_type: RowType;
  label: string;
  rate: string;
  days: string;
  amount: string;
  permanent: boolean;
};

function normalizedType(value: string | null): RowType {
  const code = (value ?? '').toLowerCase();
  if (code.startsWith('accom')) return 'ACCOMODATION';
  if (code.startsWith('handphone')) return 'HANDPHONE';
  if (code.startsWith('parking')) return 'PARKING';
  if (code.startsWith('advance')) return 'ADVANCE';
  return 'SPECIFY';
}

let keySeed = 0;
function nextKey(): string {
  keySeed += 1;
  return `section-c-${String(keySeed)}`;
}

function blankSpecify(): Row {
  return { key: nextKey(), line_type: 'SPECIFY', label: '', rate: '', days: '', amount: '0.00', permanent: false };
}

const existing = props.group.lines_c;
const permanent = (type: RowType): { rate: string; days: string; amount: string } => {
  const line = existing.find((row) => normalizedType(row.line_type) === type);
  return {
    rate: line?.rate ?? '',
    days: line?.days ?? '',
    amount: Math.abs(Number(line?.amount ?? 0)).toFixed(2),
  };
};

const rows = reactive<Row[]>([
  {
    key: nextKey(),
    line_type: 'ACCOMODATION',
    label: 'Accommodation (per night)',
    ...permanent('ACCOMODATION'),
    permanent: true,
  },
  {
    key: nextKey(),
    line_type: 'HANDPHONE',
    label: 'Handphone bill',
    ...permanent('HANDPHONE'),
    rate: '',
    days: '',
    permanent: true,
  },
  {
    key: nextKey(),
    line_type: 'PARKING',
    label: 'Monthly parking fees',
    ...permanent('PARKING'),
    rate: '',
    days: '',
    permanent: true,
  },
  {
    key: nextKey(),
    line_type: 'ADVANCE',
    label: '(Less) travelling advance',
    ...permanent('ADVANCE'),
    rate: '',
    days: '',
    permanent: true,
  },
  ...existing
    .filter((line) => {
      const type = normalizedType(line.line_type);
      return type === 'SPECIFY';
    })
    .map((line) => ({
      key: nextKey(),
      line_type: 'SPECIFY' as const,
      label: line.label ?? 'Misc',
      rate: '',
      days: '',
      amount: Math.abs(Number(line.amount)).toFixed(2),
      permanent: false,
    })),
  blankSpecify(),
]);

const specifyRows = computed(() => rows.filter((row) => row.line_type === 'SPECIFY'));

function rowAmount(row: Row): number {
  if (row.line_type === 'ACCOMODATION') {
    return (Number(row.rate) || 0) * (Number(row.days) || 0);
  }
  const value = Math.abs(Number(row.amount) || 0);
  return row.line_type === 'ADVANCE' ? -value : value;
}

function total(): string {
  return rows.reduce((sum, row) => sum + rowAmount(row), 0).toFixed(2);
}

function addSpecify(): void {
  rows.push(blankSpecify());
}

function removeRow(index: number): void {
  const row = rows[index];
  if (!row || row.permanent) return;
  rows.splice(index, 1);
}

/** Selecting a category in the trailing blank row gives the user the next "PLEASE SPECIFY" row. */
function onSpecifyChange(index: number): void {
  const row = rows[index];
  if (!row || row.permanent || row.line_type !== 'SPECIFY') return;
  if (row.label.trim().length === 0) return;
  const lastSpecify = specifyRows.value[specifyRows.value.length - 1];
  if (lastSpecify === row) addSpecify();
}

const saving = ref(false);
const error = ref<string | null>(null);
const amountPattern = /^\d{1,12}(\.\d{1,2})?$/;
const optionalAmountPattern = /^(\d{1,12}(\.\d{1,2})?)?$/;

async function save(): Promise<void> {
  const invalid = rows.find((row) => {
    if (row.line_type === 'ACCOMODATION') {
      return !optionalAmountPattern.test(row.rate.trim()) || !optionalAmountPattern.test(row.days.trim());
    }
    return !amountPattern.test(row.amount.trim());
  });
  if (invalid) {
    error.value = 'Enter valid amounts (at most two decimals); rate and days are optional.';
    return;
  }

  const payload = rows.flatMap((row) => {
    const amount = rowAmount(row).toFixed(2);
    if (row.line_type === 'ACCOMODATION') {
      return [
        {
          line_type: 'ACCOMODATION',
          label: 'Accommodation',
          amount,
          ...(row.rate.trim() ? { rate: row.rate.trim() } : {}),
          ...(row.days.trim() ? { days: row.days.trim() } : {}),
        },
      ];
    }
    if (row.line_type === 'HANDPHONE') {
      return [{ line_type: 'HANDPHONE', label: 'Handphone bill', amount }];
    }
    if (row.line_type === 'PARKING') {
      return [{ line_type: 'PARKING', label: 'Monthly parking fees', amount }];
    }
    if (row.line_type === 'ADVANCE') {
      return [
        { line_type: 'ADVANCE', label: 'Travelling advance', amount: (-Math.abs(Number(row.amount) || 0)).toFixed(2) },
      ];
    }
    if (!row.label.trim()) return [];
    return [{ line_type: 'SPECIFY', label: row.label.trim(), amount: Math.abs(Number(row.amount) || 0).toFixed(2) }];
  });

  saving.value = true;
  error.value = null;
  try {
    await replaceClaimSectionCFull(props.group.id, payload);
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
    subtitle="Permanent accommodation, handphone and parking rows, optional please-specify items and the travel advance."
    wide
    @close="emit('close')"
  >
    <div class="editor">
      <table>
        <thead>
          <tr>
            <th scope="col">Item</th>
            <th scope="col">Rate (RM)</th>
            <th scope="col">Days</th>
            <th scope="col">Amount (RM)</th>
            <th scope="col"><span class="visually-hidden">Remove</span></th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="(row, index) in rows" :key="row.key" :class="{ permanent: row.permanent }">
            <td>
              <span v-if="row.permanent">{{ row.label }}</span>
              <select v-else v-model="row.label" aria-label="Please specify item" @change="onSpecifyChange(index)">
                <option value="">PLEASE SPECIFY</option>
                <option v-for="option in SPECIFY_OPTIONS" :key="option" :value="option">{{ option }}</option>
              </select>
            </td>
            <td>
              <input
                v-if="row.line_type === 'ACCOMODATION'"
                v-model="row.rate"
                aria-label="Accommodation rate per night"
                inputmode="decimal"
              />
            </td>
            <td>
              <input
                v-if="row.line_type === 'ACCOMODATION'"
                v-model="row.days"
                aria-label="Accommodation days"
                inputmode="decimal"
              />
            </td>
            <td>
              <span v-if="row.line_type === 'ACCOMODATION'" class="computed">
                {{ formatMoney(rowAmount(row).toFixed(2)) }}
              </span>
              <input v-else v-model="row.amount" aria-label="Amount" inputmode="decimal" />
            </td>
            <td>
              <button
                v-if="!row.permanent"
                class="icon-button"
                type="button"
                aria-label="Remove row"
                @click="removeRow(index)"
              >
                ×
              </button>
            </td>
          </tr>
        </tbody>
      </table>

      <div class="footer-row">
        <button class="btn btn-secondary btn-sm" type="button" @click="addSpecify">Add please specify row</button>
        <span class="running-total">Section C total {{ formatMoney(total()) }}</span>
      </div>
      <p class="hint">
        Accommodation is the nightly rate × days. The travel advance is entered as a positive amount and subtracted from
        the total. The permanent rows are always included in the claim.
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

tr.permanent td {
  background: var(--color-mist-panel);
  font-weight: var(--weight-medium);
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

tr td:nth-child(2) input,
tr td:nth-child(3) input,
tr td:nth-child(4) input {
  text-align: right;
}

.computed {
  display: block;
  padding: 6px 7px;
  color: var(--color-ink);
  font-family: var(--font-mono);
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
