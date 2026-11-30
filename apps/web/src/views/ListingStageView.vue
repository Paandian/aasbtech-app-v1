<script setup lang="ts">
import { LEGACY_STAGES } from '@aasb/contracts';
import { useQuery } from '@tanstack/vue-query';
import { computed, ref, watch } from 'vue';
import { RouterLink, useRoute } from 'vue-router';

import { getCasefileListing, listCasefiles } from '../api/casefiles';
import AppShell from '../components/AppShell.vue';
import { formatBusinessDate, formatQuantity, stageLabel } from '../lib/format';

import type { CasefileFilters } from '../api/casefiles';
import type { CasefileListingDimension, LegacyStageCode } from '@aasb/contracts';

const PAGE_SIZE = 50;

const route = useRoute();
const page = ref(1);

const dimension = computed<CasefileListingDimension | null>(() =>
  route.params['dimension'] === 'branch' || route.params['dimension'] === 'department'
    ? (route.params['dimension'] as CasefileListingDimension)
    : null,
);
const groupId = computed(() => {
  const id = Number(route.params['id']);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
});
const stage = computed<LegacyStageCode | null>(() => {
  const raw = String(route.params['stage'] ?? '').toUpperCase();
  return (LEGACY_STAGES as readonly string[]).includes(raw) ? (raw as LegacyStageCode) : null;
});

const listingQuery = useQuery({
  queryKey: computed(() => ['casefiles', 'listing', dimension.value]),
  queryFn: () => getCasefileListing(dimension.value as CasefileListingDimension),
  enabled: computed(() => dimension.value !== null),
});

const group = computed(() => listingQuery.data.value?.groups.find((entry) => entry.id === groupId.value) ?? null);

const filters = computed<CasefileFilters | null>(() => {
  if (dimension.value === null || groupId.value === null || stage.value === null) return null;
  return {
    ...(dimension.value === 'branch' ? { branch_id: groupId.value } : { department_id: groupId.value }),
    stage: stage.value,
    page: page.value,
    page_size: PAGE_SIZE,
  };
});

const filesQuery = useQuery({
  queryKey: computed(() => ['casefiles', 'listing-stage', dimension.value, groupId.value, stage.value, page.value]),
  queryFn: () => listCasefiles(filters.value as CasefileFilters),
  enabled: computed(() => filters.value !== null),
});

const rows = computed(() => filesQuery.data.value?.data ?? []);
const total = computed(() => filesQuery.data.value?.meta.total ?? 0);
const totalPages = computed(() => Math.max(1, Math.ceil(total.value / PAGE_SIZE)));
const showingFrom = computed(() => (total.value === 0 ? 0 : (page.value - 1) * PAGE_SIZE + 1));
const showingTo = computed(() => Math.min(page.value * PAGE_SIZE, total.value));
const groupStageCount = computed(() => (stage.value ? (group.value?.stages[stage.value] ?? 0) : 0));

watch(
  () => [dimension.value, groupId.value, stage.value],
  () => {
    page.value = 1;
  },
);

function goToPage(value: number): void {
  page.value = Math.min(totalPages.value, Math.max(1, value));
}
</script>

<template>
  <AppShell>
    <nav class="breadcrumb" aria-label="Breadcrumb">
      <RouterLink :to="{ name: 'listing' }">Listing</RouterLink>
      <span class="sep">/</span>
      <RouterLink
        v-if="dimension && groupId"
        :to="{ name: 'listing-group', params: { dimension, id: String(groupId) } }"
      >
        {{ dimension === 'branch' ? 'Branch' : 'Department' }}
      </RouterLink>
      <template v-if="group">
        <span class="sep">/</span>
        <RouterLink :to="{ name: 'listing-group', params: { dimension, id: String(group.id) } }">
          {{ group.name }}
        </RouterLink>
      </template>
      <template v-if="stage">
        <span class="sep">/</span>
        <span>{{ stageLabel(stage) }}</span>
      </template>
    </nav>

    <header class="list-head">
      <div>
        <p class="eyebrow">Listing drill-down</p>
        <h1>{{ stage ? stageLabel(stage) : 'Unknown stage' }}</h1>
        <p class="lede">
          <template v-if="group"
            >{{ group.name }} · {{ formatQuantity(total) }} file{{ total === 1 ? '' : 's' }}</template
          >
          <template v-else>Files in this filtered stage.</template>
        </p>
      </div>
      <div class="head-actions">
        <RouterLink
          v-if="group"
          class="btn btn-secondary btn-sm"
          :to="{ name: 'listing-group', params: { dimension, id: String(group.id) } }"
        >
          Back to {{ group.name }}
        </RouterLink>
      </div>
    </header>

    <div v-if="!dimension || groupId === null || stage === null" class="state state-error" role="alert">
      This listing link is incomplete. Open <RouterLink :to="{ name: 'listing' }">Listing</RouterLink> and choose a
      stage.
    </div>

    <div v-else-if="listingQuery.isPending.value || filesQuery.isPending.value" class="state">Loading files.</div>

    <div v-else-if="listingQuery.isError.value || filesQuery.isError.value" class="state state-error" role="alert">
      <p>
        {{
          (listingQuery.error.value ?? filesQuery.error.value) instanceof Error
            ? (listingQuery.error.value ?? filesQuery.error.value)?.message
            : 'Could not load these files.'
        }}
      </p>
      <button class="btn btn-secondary btn-sm" type="button" @click="filesQuery.refetch()">Try again</button>
    </div>

    <section v-else class="table-panel">
      <header class="table-head">
        <div>
          <h2>{{ stageLabel(stage) }}</h2>
          <p>
            Showing {{ formatQuantity(showingFrom) }}–{{ formatQuantity(showingTo) }} of
            {{ formatQuantity(total) }}
            <span v-if="groupStageCount > 0" class="stage-count"
              >· {{ formatQuantity(groupStageCount) }} in this stage</span
            >
          </p>
        </div>
      </header>

      <div class="table-scroll">
        <table>
          <thead>
            <tr>
              <th scope="col" class="col-no">No.</th>
              <th scope="col">Vehicle no.</th>
              <th scope="col">AA ref</th>
              <th scope="col">Insurer</th>
              <th scope="col">DOA</th>
              <th scope="col" class="col-days">Days</th>
              <th scope="col">Adjuster</th>
              <th scope="col">Status</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="(row, index) in rows" :key="row.id">
              <td class="col-no">{{ showingFrom + index }}</td>
              <td class="mono">{{ (row.vehicle_no ?? '-').toUpperCase() }}</td>
              <td>
                <RouterLink class="ref" :to="{ name: 'casefile', params: { id: row.id } }">
                  {{ row.reference }}
                </RouterLink>
              </td>
              <td>{{ row.insurer_name ?? '-' }}</td>
              <td>{{ formatBusinessDate(row.received_at) }}</td>
              <td class="col-days">{{ row.days_open ?? '-' }}</td>
              <td>{{ row.adjuster_name ?? '-' }}</td>
              <td>
                <span class="status-pill">{{ stageLabel(row.legacy_stage ?? stage) }}</span>
              </td>
            </tr>
          </tbody>
        </table>
      </div>

      <p v-if="rows.length === 0" class="state">No files in this stage.</p>

      <footer v-if="total > 0" class="table-foot">
        <span class="foot-count"
          >{{ formatQuantity(showingFrom) }}–{{ formatQuantity(showingTo) }} of {{ formatQuantity(total) }}</span
        >
        <div class="pager" aria-label="Pagination">
          <button class="btn btn-secondary btn-sm" type="button" :disabled="page <= 1" @click="goToPage(1)">
            First
          </button>
          <button class="btn btn-secondary btn-sm" type="button" :disabled="page <= 1" @click="goToPage(page - 1)">
            Previous
          </button>
          <span class="page-label">Page {{ page }} of {{ totalPages }}</span>
          <button
            class="btn btn-secondary btn-sm"
            type="button"
            :disabled="page >= totalPages"
            @click="goToPage(page + 1)"
          >
            Next
          </button>
          <button
            class="btn btn-secondary btn-sm"
            type="button"
            :disabled="page >= totalPages"
            @click="goToPage(totalPages)"
          >
            Last
          </button>
        </div>
      </footer>
    </section>
  </AppShell>
</template>

<style scoped>
.breadcrumb {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
  margin-bottom: var(--space-12);
  color: var(--color-ash-gray);
  font-size: var(--text-date);
}

.breadcrumb a {
  color: var(--color-primary);
  text-decoration: none;
}

.sep {
  color: var(--color-fog-gray);
}

.list-head {
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  gap: var(--space-16);
  margin-bottom: var(--space-16);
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

.head-actions {
  display: flex;
  gap: 8px;
  flex: 0 0 auto;
}

.table-panel {
  overflow: hidden;
  border: 1px solid var(--color-hairline);
  border-radius: var(--radius-card);
  background: var(--color-paper);
  box-shadow: var(--shadow-hairline-lift);
}

.table-head {
  padding: 14px var(--space-16);
  border-bottom: 1px solid var(--color-hairline);
}

.table-head h2 {
  margin: 0;
  color: var(--color-ink);
  font-size: 15px;
  font-weight: var(--weight-medium);
}

.table-head p {
  margin: 3px 0 0;
  color: var(--color-ash-gray);
  font-size: var(--text-date);
}

.stage-count {
  color: var(--color-graphite);
}

.table-scroll {
  overflow-x: auto;
}

table {
  width: 100%;
  min-width: 860px;
  border-collapse: collapse;
  font-size: 12px;
}

th {
  padding: 9px 12px;
  border-bottom: 1px solid var(--color-hairline);
  background: var(--color-mist-panel);
  color: var(--color-ash-gray);
  font-size: 10px;
  font-weight: var(--weight-medium);
  text-align: left;
  text-transform: uppercase;
  white-space: nowrap;
}

td {
  padding: 10px 12px;
  border-bottom: 1px solid var(--color-hairline);
  color: var(--color-graphite);
  vertical-align: middle;
}

tbody tr:hover {
  background: var(--color-mist-panel);
}

tbody tr:last-child td {
  border-bottom: 0;
}

.col-no {
  width: 48px;
  color: var(--color-ash-gray);
  text-align: right;
}

.col-days {
  width: 64px;
  text-align: right;
  white-space: nowrap;
}

.mono {
  font-family: var(--font-mono);
  font-size: 11px;
}

.ref {
  color: var(--color-primary);
  font-weight: var(--weight-medium);
  text-decoration: none;
  white-space: nowrap;
}

.ref:hover {
  text-decoration: underline;
}

.status-pill {
  display: inline-flex;
  align-items: center;
  min-height: 22px;
  padding: 0 8px;
  border-radius: var(--radius-pill);
  background: var(--color-success-wash, #e8f5ec);
  color: var(--color-success-strong, #18733c);
  font-size: 10px;
  font-weight: var(--weight-medium);
  white-space: nowrap;
}

.table-foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-12);
  padding: 10px var(--space-16);
  border-top: 1px solid var(--color-hairline);
}

.foot-count,
.page-label {
  color: var(--color-ash-gray);
  font-size: var(--text-date);
  font-variant-numeric: tabular-nums;
}

.pager {
  display: flex;
  align-items: center;
  gap: 8px;
}

.state {
  padding: 28px 20px;
  color: var(--color-graphite);
  text-align: center;
}

.state-error {
  color: var(--color-danger-strong);
}

@media (max-width: 760px) {
  .list-head {
    align-items: flex-start;
    flex-direction: column;
  }

  .table-foot {
    align-items: flex-start;
    flex-direction: column;
  }

  .pager {
    flex-wrap: wrap;
  }
}
</style>
