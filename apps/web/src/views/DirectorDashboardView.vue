<script setup lang="ts">
import { useQuery } from '@tanstack/vue-query';
import { computed } from 'vue';

import { getDirectorDashboard } from '../api/dashboard';
import AppShell from '../components/AppShell.vue';
import { formatAmount, formatMoney, formatQuantity, formatTimestamp } from '../lib/format';

import type { DirectorDashboard } from '@aasb/contracts';

const query = useQuery({ queryKey: ['dashboard', 'director'], queryFn: getDirectorDashboard });
const data = computed<DirectorDashboard | null>(() => query.data.value ?? null);

const pulse = computed(() => data.value?.pulse);
const maxTrend = computed(() => {
  const rows = data.value?.trend ?? [];
  return Math.max(1, ...rows.flatMap((row) => [row.received, row.closed]));
});

function percent(value: number | null): string {
  return value === null ? '-' : `${value.toFixed(1)}%`;
}

function days(value: number | null): string {
  return value === null ? '-' : `${value.toFixed(1)}d`;
}

function monthLabel(month: string): string {
  const [year, value] = month.split('-');
  return new Intl.DateTimeFormat('en-GB', { month: 'short', year: '2-digit' }).format(
    new Date(`${year}-${value}-01T00:00:00.000Z`),
  );
}
</script>

<template>
  <AppShell>
    <nav class="breadcrumb" aria-label="Breadcrumb"><span>Director dashboard</span></nav>

    <header class="page-head">
      <div>
        <p class="eyebrow">Firm-wide oversight</p>
        <h1>Director dashboard</h1>
        <p class="lede">Read-only view of volume, TAT risk, branch/insurer performance and invoicing.</p>
        <p v-if="data" class="generated">As at {{ formatTimestamp(data.generated_at) }}</p>
      </div>
      <button
        class="btn btn-secondary btn-sm"
        type="button"
        :disabled="query.isFetching.value"
        @click="query.refetch()"
      >
        {{ query.isFetching.value ? 'Refreshing.' : 'Refresh' }}
      </button>
    </header>

    <div v-if="query.isPending.value" class="state">Loading dashboard.</div>
    <div v-else-if="query.isError.value" class="state state-error" role="alert">
      <p>{{ query.error.value instanceof Error ? query.error.value.message : 'Could not load the dashboard.' }}</p>
      <button class="btn btn-secondary btn-sm" type="button" @click="query.refetch()">Try again</button>
    </div>

    <template v-else-if="data && pulse">
      <section class="pulse-grid" aria-label="Firm pulse">
        <div class="pulse-card" :title="data.definitions['active_files']">
          <span>Active files</span><strong>{{ formatQuantity(pulse.active_files) }}</strong>
        </div>
        <div class="pulse-card" :title="data.definitions['new_this_month']">
          <span>New this month</span><strong>{{ formatQuantity(pulse.new_this_month) }}</strong>
        </div>
        <div class="pulse-card" :title="data.definitions['closed_this_month']">
          <span>Closed this month</span><strong>{{ formatQuantity(pulse.closed_this_month) }}</strong>
        </div>
        <div class="pulse-card" :title="data.definitions['average_open_days']">
          <span>Avg open age</span><strong>{{ days(pulse.average_open_days) }}</strong>
        </div>
        <div class="pulse-card" :title="data.definitions['average_days_to_close']">
          <span>Avg days to close</span><strong>{{ days(pulse.average_days_to_close) }}</strong>
        </div>
        <div class="pulse-card is-warning" :title="data.definitions['tat_alert']">
          <span>TAT alert</span><strong>{{ formatQuantity(pulse.tat_alert) }}</strong>
        </div>
        <div class="pulse-card is-danger" :title="data.definitions['tat_overdue']">
          <span>TAT overdue</span><strong>{{ formatQuantity(pulse.tat_overdue) }}</strong>
        </div>
        <div class="pulse-card" :title="data.definitions['tat_compliance_pct']">
          <span>TAT compliance</span><strong>{{ percent(pulse.tat_compliance_pct) }}</strong>
        </div>
      </section>

      <section class="finance-strip">
        <div>
          <span>Invoiced MTD</span><strong>{{ formatMoney(data.invoiced_mtd) }}</strong>
        </div>
        <div>
          <span>Invoiced YTD</span><strong>{{ formatMoney(data.invoiced_ytd) }}</strong>
        </div>
      </section>

      <section class="trend-panel">
        <header>
          <div>
            <h2>12-month trend</h2>
            <p>Received, closed and invoiced value by Kuala Lumpur month.</p>
          </div>
        </header>
        <div class="trend">
          <div v-for="point in data.trend" :key="point.month" class="trend-month">
            <div class="bars">
              <span
                class="bar is-received"
                :style="{ height: `${Math.max(2, (point.received / maxTrend) * 100)}%` }"
                :title="`${point.received} received`"
              ></span>
              <span
                class="bar is-closed"
                :style="{ height: `${Math.max(2, (point.closed / maxTrend) * 100)}%` }"
                :title="`${point.closed} closed`"
              ></span>
            </div>
            <span class="trend-label">{{ monthLabel(point.month) }}</span>
            <span class="trend-value">{{ formatAmount(point.invoiced) }}</span>
          </div>
        </div>
        <div class="legend">
          <span class="is-received">Received</span><span class="is-closed">Closed</span><span>Value in RM below</span>
        </div>
      </section>

      <div class="table-grid">
        <section class="panel">
          <header>
            <h2>Branch scorecard</h2>
            <p>Active work, closures this month and TAT risk.</p>
          </header>
          <div class="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>Branch</th>
                  <th>Active</th>
                  <th>Closed MTD</th>
                  <th>Avg close</th>
                  <th>TAT %</th>
                  <th>Overdue</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="row in data.branches" :key="row.id">
                  <td>
                    <span class="mono">{{ row.code }}</span> {{ row.name }}
                  </td>
                  <td>{{ row.active }}</td>
                  <td>{{ row.closed_mtd }}</td>
                  <td>{{ days(row.average_days_to_close) }}</td>
                  <td>{{ percent(row.tat_compliance_pct) }}</td>
                  <td :class="{ danger: row.tat_overdue > 0 }">{{ row.tat_overdue }}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </section>

        <section class="panel">
          <header>
            <h2>Outstanding by department</h2>
            <p>Active and overdue work, with invoiced value this month.</p>
          </header>
          <div class="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>Department</th>
                  <th>Active</th>
                  <th>Overdue</th>
                  <th>Invoiced MTD (RM)</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="row in data.departments" :key="row.id">
                  <td>
                    <span class="mono">{{ row.code }}</span> {{ row.name }}
                  </td>
                  <td>{{ row.active }}</td>
                  <td :class="{ danger: row.overdue > 0 }">{{ row.overdue }}</td>
                  <td>{{ formatAmount(row.invoiced_mtd) }}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </section>
      </div>

      <section class="panel">
        <header>
          <h2>Top insurers</h2>
          <p>Open work and TAT performance by insurer.</p>
        </header>
        <div class="table-scroll">
          <table>
            <thead>
              <tr>
                <th>Insurer</th>
                <th>Active</th>
                <th>Closed MTD</th>
                <th>Avg close</th>
                <th>TAT %</th>
                <th>Overdue</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="row in data.insurers.slice(0, 10)" :key="row.id">
                <td>{{ row.name }}</td>
                <td>{{ row.active }}</td>
                <td>{{ row.closed_mtd }}</td>
                <td>{{ days(row.average_days_to_close) }}</td>
                <td>{{ percent(row.tat_compliance_pct) }}</td>
                <td :class="{ danger: row.tat_overdue > 0 }">{{ row.tat_overdue }}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      <details class="definitions">
        <summary>Metric definitions</summary>
        <dl>
          <template v-for="(text, key) in data.definitions" :key="key">
            <dt>{{ key.replaceAll('_', ' ') }}</dt>
            <dd>{{ text }}</dd>
          </template>
        </dl>
      </details>
    </template>
  </AppShell>
</template>

<style scoped>
.breadcrumb {
  margin-bottom: var(--space-12);
  color: var(--color-ash-gray);
  font-size: var(--text-date);
}

.page-head {
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  gap: var(--space-16);
  margin-bottom: var(--space-20, 20px);
}

.eyebrow {
  margin: 0 0 5px;
  color: var(--color-primary);
  font-size: var(--text-label);
  font-weight: var(--weight-medium);
  letter-spacing: 0.4px;
  text-transform: uppercase;
}

h1 {
  margin: 0;
  color: var(--color-ink);
  font-size: var(--text-heading);
  font-weight: var(--weight-w450);
  letter-spacing: -0.6px;
}

.lede {
  margin: 5px 0 0;
  color: var(--color-graphite);
  font-size: var(--text-ui);
}

.generated {
  margin: 4px 0 0;
  color: var(--color-ash-gray);
  font-size: var(--text-date);
}

.pulse-grid {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: var(--space-12);
  margin-bottom: var(--space-12);
}

.pulse-card {
  display: grid;
  gap: 3px;
  padding: 14px var(--space-16);
  border: 1px solid var(--color-hairline);
  border-radius: var(--radius-card);
  background: var(--color-paper);
  box-shadow: var(--shadow-hairline-lift);
}

.pulse-card span {
  color: var(--color-ash-gray);
  font-size: var(--text-label);
  text-transform: uppercase;
}

.pulse-card strong {
  color: var(--color-ink);
  font-size: 24px;
  font-weight: var(--weight-w450);
  line-height: 1.1;
}

.pulse-card.is-warning strong {
  color: var(--color-warning-strong);
}

.pulse-card.is-danger strong {
  color: var(--color-danger-strong);
}

.finance-strip {
  display: flex;
  gap: var(--space-32);
  margin-bottom: var(--space-12);
  padding: 12px 16px;
  border: 1px solid var(--color-hairline);
  border-radius: var(--radius-card);
  background: var(--color-mist-panel);
}

.finance-strip div {
  display: grid;
  gap: 2px;
}

.finance-strip span {
  color: var(--color-ash-gray);
  font-size: var(--text-label);
  text-transform: uppercase;
}

.finance-strip strong {
  color: var(--color-ink);
  font-size: 15px;
  font-weight: var(--weight-medium);
}

.trend-panel,
.panel {
  margin-bottom: var(--space-12);
  padding: var(--space-18, 18px);
  border: 1px solid var(--color-hairline);
  border-radius: var(--radius-card);
  background: var(--color-paper);
  box-shadow: var(--shadow-hairline-lift);
}

.panel header h2,
.trend-panel header h2 {
  margin: 0;
  color: var(--color-ink);
  font-size: 15px;
  font-weight: var(--weight-medium);
}

.panel header p,
.trend-panel header p {
  margin: 3px 0 0;
  color: var(--color-ash-gray);
  font-size: var(--text-date);
}

.trend {
  display: grid;
  grid-template-columns: repeat(12, minmax(0, 1fr));
  align-items: end;
  gap: 6px;
  height: 150px;
  margin-top: 14px;
  padding-top: 8px;
  border-bottom: 1px solid var(--color-hairline);
}

.trend-month {
  display: grid;
  grid-template-rows: 1fr auto auto;
  height: 100%;
  gap: 4px;
  text-align: center;
}

.bars {
  display: flex;
  align-items: flex-end;
  justify-content: center;
  gap: 2px;
  min-height: 0;
}

.bar {
  width: 7px;
  min-height: 2px;
  border-radius: 2px 2px 0 0;
}

.bar.is-received {
  background: var(--color-primary);
}

.bar.is-closed {
  background: var(--color-success);
}

.trend-label {
  color: var(--color-ash-gray);
  font-size: 9px;
  white-space: nowrap;
}

.trend-value {
  color: var(--color-graphite);
  font-size: 8px;
  white-space: nowrap;
}

.legend {
  display: flex;
  gap: 14px;
  margin-top: 8px;
  color: var(--color-ash-gray);
  font-size: 10px;
}

.legend span::before {
  display: inline-block;
  width: 7px;
  height: 7px;
  margin-right: 4px;
  border-radius: 2px;
  content: '';
}

.legend .is-received::before {
  background: var(--color-primary);
}

.legend .is-closed::before {
  background: var(--color-success);
}

.table-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: var(--space-12);
}

.table-scroll {
  overflow-x: auto;
  margin-top: 10px;
}

table {
  width: 100%;
  border-collapse: collapse;
  font-size: 11px;
}

th {
  padding: 7px 8px;
  border-bottom: 1px solid var(--color-hairline);
  color: var(--color-ash-gray);
  font-size: 9px;
  font-weight: var(--weight-medium);
  text-align: left;
  text-transform: uppercase;
}

td {
  padding: 7px 8px;
  border-bottom: 1px solid var(--color-hairline);
  white-space: nowrap;
}

td.danger {
  color: var(--color-danger-strong);
  font-weight: var(--weight-medium);
}

.mono {
  color: var(--color-ash-gray);
  font-family: var(--font-mono);
  font-size: 10px;
}

.definitions {
  margin-top: var(--space-16);
  color: var(--color-graphite);
  font-size: var(--text-date);
}

.definitions summary {
  cursor: pointer;
  font-weight: var(--weight-medium);
}

.definitions dl {
  display: grid;
  grid-template-columns: 200px minmax(0, 1fr);
  gap: 6px 12px;
  margin: 10px 0 0;
}

.definitions dt {
  color: var(--color-ink);
  text-transform: capitalize;
}

.definitions dd {
  margin: 0;
}

.state {
  padding: 28px 20px;
  color: var(--color-graphite);
  text-align: center;
}

.state-error {
  color: var(--color-danger-strong);
}

@media (max-width: 1000px) {
  .pulse-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }

  .table-grid {
    grid-template-columns: 1fr;
  }

  .trend {
    overflow-x: auto;
    grid-template-columns: repeat(12, 60px);
  }
}

@media (max-width: 700px) {
  .page-head {
    align-items: flex-start;
    flex-direction: column;
  }

  .pulse-grid {
    grid-template-columns: 1fr;
  }

  .finance-strip {
    flex-direction: column;
    gap: 10px;
  }
}
</style>
