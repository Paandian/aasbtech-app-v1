<script setup lang="ts">
import { reactive, ref } from 'vue';

import { ApiError } from '../api/client';
import { replaceClaimSectionA } from '../api/claims';
import { formatAmount } from '../lib/format';
import AppDialog from './AppDialog.vue';

import type { ClaimGroupDetail } from '@aasb/contracts';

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
  line_id: number;
  reference: string;
  invoice: string;
  place: string;
  values: Record<ComponentKey, string>;
  reason: string;
};

const rows = reactive<Row[]>(
  props.group.lines_a.map((line) => ({
    line_id: line.id ?? 0,
    reference: line.casefile_reference ?? (line.casefile_id ? `#${String(line.casefile_id)}` : '—'),
    invoice: line.invoice_no ?? '—',
    place: line.place_of_loss ?? '—',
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
    reason: '',
  })),
);

const saving = ref(false);
const error = ref<string | null>(null);
const amountPattern = /^\d{1,12}(\.\d{1,2})?$/;

function total(row: Row): string {
  let sum = 0;
  for (const component of COMPONENTS) sum += Number(row.values[component.key]) || 0;
  return sum.toFixed(2);
}

async function save(): Promise<void> {
  const invalid = rows.find((row) =>
    COMPONENTS.some((component) => !amountPattern.test(row.values[component.key].trim())),
  );
  if (invalid) {
    error.value = 'Enter a non-negative amount with at most two decimals for every component.';
    return;
  }

  saving.value = true;
  error.value = null;
  try {
    await replaceClaimSectionA(props.group.id, {
      rows: rows.map((row) => ({
        line_id: row.line_id,
        trav_mileage: row.values.trav_mileage.trim(),
        additional: row.values.additional.trim(),
        sd_stamps: row.values.sd_stamps.trim(),
        medical_report: row.values.medical_report.trim(),
        police_doc: row.values.police_doc.trim(),
        jpj_doc: row.values.jpj_doc.trim(),
        misc: row.values.misc.trim(),
        typing: row.values.typing.trim(),
        ...(row.reason.trim() ? { reason: row.reason.trim() } : {}),
      })),
    });
    emit('saved');
    emit('close');
  } catch (caught) {
    error.value = caught instanceof ApiError || caught instanceof Error ? caught.message : 'Could not save Section A.';
  } finally {
    saving.value = false;
  }
}
</script>

<template>
  <AppDialog
    title="Section A amounts"
    subtitle="Corrections before the day-6 lock. The casefile invoice and the investigation record stay unchanged."
    xl
    @close="emit('close')"
  >
    <div class="editor">
      <table>
        <thead>
          <tr>
            <th scope="col">Casefile</th>
            <th scope="col">Invoice</th>
            <th scope="col">Place</th>
            <th v-for="component in COMPONENTS" :key="component.key" scope="col" class="num">
              {{ component.label }}
            </th>
            <th scope="col" class="num">Total</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="row in rows" :key="row.line_id">
            <td class="ref">{{ row.reference }}</td>
            <td>{{ row.invoice }}</td>
            <td>{{ row.place }}</td>
            <td v-for="component in COMPONENTS" :key="component.key" class="input-cell">
              <input
                v-model="row.values[component.key]"
                inputmode="decimal"
                :aria-label="`${component.label} amount`"
              />
            </td>
            <td class="num total">{{ formatAmount(total(row)) }}</td>
          </tr>
        </tbody>
      </table>
      <p v-if="rows.length === 0" class="empty">No Section A lines yet.</p>
      <p v-if="error" class="error" role="alert">{{ error }}</p>
    </div>
    <template #footer>
      <button class="btn btn-secondary" type="button" :disabled="saving" @click="emit('close')">Cancel</button>
      <button class="btn btn-primary" type="button" :disabled="saving || rows.length === 0" @click="save">
        {{ saving ? 'Saving…' : 'Save Section A' }}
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
  white-space: nowrap;
}

td {
  padding: 5px 6px;
  border-bottom: 1px solid var(--color-hairline);
  color: var(--color-ink);
  vertical-align: middle;
}

.num {
  text-align: right;
}

.ref {
  font-family: var(--font-mono);
  font-size: 10px;
  white-space: nowrap;
}

.input-cell input {
  width: 68px;
  padding: 5px 6px;
  border: 1px solid var(--color-hairline);
  border-radius: var(--radius-inner);
  background: var(--color-paper);
  color: var(--color-ink);
  font: inherit;
  text-align: right;
}

.total {
  font-family: var(--font-mono);
  white-space: nowrap;
}

.empty {
  margin: 0;
  color: var(--color-ash-gray);
  font-size: var(--text-date);
}

.error {
  margin: 0;
  color: var(--color-danger-strong);
  font-size: var(--text-date);
}
</style>
