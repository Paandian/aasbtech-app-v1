<script setup lang="ts">
import { computed } from 'vue';
import { RouterLink } from 'vue-router';

import { claimLineType, sortClaimLinesByInvoice } from '../lib/claims';
import { formatMoney } from '../lib/format';

import type { ClaimGroupDetail } from '@aasb/contracts';

const props = defineProps<{
  lines: ClaimGroupDetail['lines_a'];
  label: string;
}>();

const ordered = computed(() => sortClaimLinesByInvoice(props.lines));

const totals = computed(() => {
  const totalFor = (
    key:
      | 'invoice_amount'
      | 'adj_fees'
      | 'trav_mileage'
      | 'additional'
      | 'sd_stamps'
      | 'medical_report'
      | 'police_doc'
      | 'jpj_doc'
      | 'misc'
      | 'typing'
      | 'amount',
  ): string => props.lines.reduce((sum, line) => sum + Number(line[key] ?? 0), 0).toFixed(2);
  return {
    invoiceAmount: totalFor('invoice_amount'),
    adjFees: totalFor('adj_fees'),
    travel: totalFor('trav_mileage'),
    additional: totalFor('additional'),
    sdStamps: totalFor('sd_stamps'),
    medical: totalFor('medical_report'),
    police: totalFor('police_doc'),
    jpj: totalFor('jpj_doc'),
    misc: totalFor('misc'),
    typing: totalFor('typing'),
    amount: totalFor('amount'),
  };
});

function fileNo(line: ClaimGroupDetail['lines_a'][number]): string {
  if (line.file_no) return line.file_no;
  if (line.casefile_id !== null) return String(line.casefile_id);
  return line.casefile_reference ?? '—';
}

function money(value: string | null): string {
  return value === null ? '—' : formatMoney(value);
}
</script>

<template>
  <div class="claim-lines-wrap">
    <table class="claim-lines">
      <thead>
        <tr>
          <th scope="col">No.</th>
          <th scope="col">Type</th>
          <th scope="col">File no.</th>
          <th scope="col">Vehicle no.</th>
          <th scope="col">Insurer</th>
          <th scope="col">Inv no.</th>
          <th scope="col" class="num">Inv amt</th>
          <th scope="col" class="num">Adj fees</th>
          <th scope="col">Place of loss</th>
          <th scope="col" class="num">Travel</th>
          <th scope="col" class="num">Add.</th>
          <th scope="col" class="num">SD &amp; stamps</th>
          <th scope="col" class="num">Medical</th>
          <th scope="col" class="num">Police</th>
          <th scope="col" class="num">JPJ</th>
          <th scope="col" class="num">Misc</th>
          <th scope="col" class="num">Typing</th>
          <th scope="col" class="num">Total</th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="(line, index) in ordered" :key="line.id ?? `${line.casefile_id ?? 'line'}-${index}`">
          <td class="num">{{ index + 1 }}</td>
          <td>{{ claimLineType(line) }}</td>
          <td>
            <RouterLink
              v-if="line.casefile_id !== null"
              class="ref-link"
              :to="{ name: 'casefile', params: { id: String(line.casefile_id) } }"
              :title="line.casefile_reference ?? undefined"
            >
              {{ fileNo(line) }}
            </RouterLink>
            <span v-else>{{ fileNo(line) }}</span>
          </td>
          <td>{{ (line.vehicle_no ?? '—').toUpperCase() }}</td>
          <td>{{ line.insurer_name ?? '—' }}</td>
          <td>{{ line.invoice_no ?? '—' }}</td>
          <td class="num money">{{ money(line.invoice_amount) }}</td>
          <td class="num money">{{ money(line.adj_fees) }}</td>
          <td>{{ line.place_of_loss ?? '—' }}</td>
          <td class="num money">{{ formatMoney(line.trav_mileage) }}</td>
          <td class="num money">{{ formatMoney(line.additional) }}</td>
          <td class="num money">{{ formatMoney(line.sd_stamps) }}</td>
          <td class="num money">{{ formatMoney(line.medical_report) }}</td>
          <td class="num money">{{ formatMoney(line.police_doc) }}</td>
          <td class="num money">{{ formatMoney(line.jpj_doc) }}</td>
          <td class="num money">{{ formatMoney(line.misc) }}</td>
          <td class="num money">{{ formatMoney(line.typing) }}</td>
          <td class="num money">{{ formatMoney(line.amount) }}</td>
        </tr>
      </tbody>
      <tfoot>
        <tr class="subtotal-row">
          <td colspan="6" class="num">{{ label }}</td>
          <td class="num money">{{ formatMoney(totals.invoiceAmount) }}</td>
          <td class="num money">{{ formatMoney(totals.adjFees) }}</td>
          <td></td>
          <td class="num money">{{ formatMoney(totals.travel) }}</td>
          <td class="num money">{{ formatMoney(totals.additional) }}</td>
          <td class="num money">{{ formatMoney(totals.sdStamps) }}</td>
          <td class="num money">{{ formatMoney(totals.medical) }}</td>
          <td class="num money">{{ formatMoney(totals.police) }}</td>
          <td class="num money">{{ formatMoney(totals.jpj) }}</td>
          <td class="num money">{{ formatMoney(totals.misc) }}</td>
          <td class="num money">{{ formatMoney(totals.typing) }}</td>
          <td class="num money">{{ formatMoney(totals.amount) }}</td>
        </tr>
      </tfoot>
    </table>
  </div>
</template>

<style scoped>
.claim-lines-wrap {
  overflow-x: auto;
  border-top: 1px solid var(--color-hairline);
}

.claim-lines {
  width: 100%;
  min-width: 1320px;
  border-collapse: collapse;
  font-size: 11px;
}

.claim-lines th,
.claim-lines td {
  padding: 7px 6px;
  border-bottom: 1px solid var(--color-hairline);
  text-align: left;
  white-space: nowrap;
}

.claim-lines th {
  background: var(--color-mist-panel);
  color: var(--color-ash-gray);
  font-size: 9px;
  font-weight: var(--weight-medium);
  letter-spacing: 0.03em;
  text-transform: uppercase;
}

.claim-lines .num {
  text-align: right;
}

.claim-lines .money {
  font-family: var(--font-mono);
  font-variant-numeric: tabular-nums;
}

.claim-lines tfoot .subtotal-row td {
  background: var(--color-mist-panel);
  color: var(--color-ink);
  font-weight: var(--weight-medium);
}

.ref-link {
  color: var(--color-graphite);
  text-decoration: underline;
}
</style>
