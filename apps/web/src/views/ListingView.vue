<script setup lang="ts">
import { LEGACY_STAGES } from '@aasb/contracts';
import { useQuery } from '@tanstack/vue-query';
import { computed, ref, watch } from 'vue';
import { RouterLink, useRoute, useRouter } from 'vue-router';

import { getCasefileListing } from '../api/casefiles';
import AppShell from '../components/AppShell.vue';
import { formatQuantity, stageLabel } from '../lib/format';
import { useAuthStore } from '../stores/auth';

import type { CasefileListingDimension, CasefileListingGroup } from '@aasb/contracts';

const auth = useAuthStore();
const route = useRoute();
const router = useRouter();

const storageKey = `aasb.listing.tab.${String(auth.user?.id ?? 0)}`;
const routeDimension = computed<CasefileListingDimension | null>(() =>
  route.params['dimension'] === 'branch' || route.params['dimension'] === 'department'
    ? (route.params['dimension'] as CasefileListingDimension)
    : null,
);

function initialDimension(): CasefileListingDimension {
  if (routeDimension.value) return routeDimension.value;
  try {
    const stored = localStorage.getItem(storageKey);
    if (stored === 'branch' || stored === 'department') return stored;
  } catch {
    // Ignore storage failures.
  }
  return 'department';
}

const dimension = ref<CasefileListingDimension>(initialDimension());
const groupId = computed(() => {
  const raw = route.params['id'];
  const id = Number(raw);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
});

const listingQuery = useQuery({
  queryKey: computed(() => ['casefiles', 'listing', dimension.value]),
  queryFn: () => getCasefileListing(dimension.value),
});

const groups = computed(() => listingQuery.data.value?.groups ?? []);
const selectedGroup = computed<CasefileListingGroup | null>(
  () => groups.value.find((group) => group.id === groupId.value) ?? null,
);
const stageRows = computed(() => {
  const stages = selectedGroup.value?.stages ?? {};
  return LEGACY_STAGES.filter((code) => (stages[code] ?? 0) > 0).map((code) => ({
    code,
    label: stageLabel(code),
    count: stages[code] ?? 0,
  }));
});

watch(dimension, (value) => {
  try {
    localStorage.setItem(storageKey, value);
  } catch {
    // Ignore storage failures.
  }
  if (groupId.value !== null) void router.push({ name: 'listing' });
});

watch(
  routeDimension,
  (value) => {
    if (value && value !== dimension.value) dimension.value = value;
  },
  { immediate: true },
);

function selectDimension(value: CasefileListingDimension): void {
  dimension.value = value;
}

function openGroup(group: CasefileListingGroup): void {
  void router.push({
    name: 'listing-group',
    params: { dimension: dimension.value, id: String(group.id) },
  });
}

function queueQuery(stage?: string): Record<string, string | number> {
  const group = selectedGroup.value;
  if (!group) return {};
  const key = dimension.value === 'branch' ? 'branch_id' : 'department_id';
  return { [key]: group.id, ...(stage ? { stage } : {}) };
}
</script>

<template>
  <AppShell>
    <nav class="breadcrumb" aria-label="Breadcrumb">
      <RouterLink :to="{ name: 'listing' }">Listing</RouterLink>
      <template v-if="selectedGroup">
        <span class="sep">/</span><span>{{ dimension === 'branch' ? 'Branch' : 'Department' }}</span>
        <span class="sep">/</span><span>{{ selectedGroup.code }}</span>
      </template>
    </nav>

    <header class="list-head">
      <div>
        <h1>{{ selectedGroup ? selectedGroup.name : 'Listing' }}</h1>
        <p class="lede">
          {{
            selectedGroup
              ? 'Active and archived files for this group, by stage.'
              : 'Browse the firm by department or branch.'
          }}
        </p>
      </div>
      <div class="head-actions">
        <RouterLink v-if="selectedGroup" class="btn btn-secondary btn-sm" :to="{ name: 'listing' }"
          >All groups</RouterLink
        >
        <RouterLink
          v-if="selectedGroup"
          class="btn btn-primary btn-sm"
          :to="{ name: 'casefiles', query: queueQuery() }"
        >
          Open queue
        </RouterLink>
      </div>
    </header>

    <div v-if="!selectedGroup" class="tabs" role="tablist" aria-label="Listing grouping">
      <button
        class="tab"
        :class="{ 'is-active': dimension === 'department' }"
        type="button"
        role="tab"
        :aria-selected="dimension === 'department'"
        @click="selectDimension('department')"
      >
        Department
      </button>
      <button
        class="tab"
        :class="{ 'is-active': dimension === 'branch' }"
        type="button"
        role="tab"
        :aria-selected="dimension === 'branch'"
        @click="selectDimension('branch')"
      >
        Branch
      </button>
    </div>

    <div v-if="listingQuery.isPending.value" class="state">Loading listing.</div>
    <div v-else-if="listingQuery.isError.value" class="state state-error" role="alert">
      <p>
        {{
          listingQuery.error.value instanceof Error ? listingQuery.error.value.message : 'Could not load the listing.'
        }}
      </p>
      <button class="btn btn-secondary btn-sm" type="button" @click="listingQuery.refetch()">Try again</button>
    </div>

    <template v-else-if="selectedGroup">
      <section class="summary-cards">
        <div class="summary-card">
          <span>Total</span><strong>{{ formatQuantity(selectedGroup.total) }}</strong>
        </div>
        <div class="summary-card">
          <span>Active</span><strong>{{ formatQuantity(selectedGroup.active) }}</strong>
        </div>
        <div class="summary-card">
          <span>Archived</span><strong>{{ formatQuantity(selectedGroup.archived) }}</strong>
        </div>
      </section>

      <section class="stage-grid" aria-label="Stage counts">
        <RouterLink
          v-for="stage in stageRows"
          :key="stage.code"
          class="stage-card"
          :to="{ name: 'casefiles', query: queueQuery(stage.code) }"
        >
          <span class="stage-code">{{ stage.code }}</span>
          <span class="stage-name">{{ stage.label }}</span>
          <strong>{{ formatQuantity(stage.count) }}</strong>
        </RouterLink>
        <p v-if="stageRows.length === 0" class="state">No active stage counts.</p>
      </section>
    </template>

    <section v-else class="group-grid">
      <button v-for="group in groups" :key="group.id" class="group-card" type="button" @click="openGroup(group)">
        <span class="group-key">{{ group.code }}</span>
        <span class="group-name">{{ group.name }}</span>
        <span class="group-counts">
          <span>{{ formatQuantity(group.total) }} total</span>
          <span>{{ formatQuantity(group.active) }} active</span>
          <span>{{ formatQuantity(group.archived) }} archived</span>
        </span>
        <span class="stage-mini">
          <span v-for="(count, code) in group.stages" :key="code" :title="stageLabel(String(code))">
            {{ String(code) }} {{ count }}
          </span>
        </span>
      </button>
      <p v-if="groups.length === 0" class="state">No groups in scope.</p>
    </section>
  </AppShell>
</template>

<style scoped>
.breadcrumb {
  display: flex;
  align-items: center;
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
}

.tabs {
  display: inline-flex;
  gap: 2px;
  margin-bottom: var(--space-16);
  padding: 3px;
  border: 1px solid var(--color-hairline);
  border-radius: var(--radius-inner);
  background: var(--color-mist-panel);
}

.tab {
  height: 30px;
  padding: 0 14px;
  border: 0;
  border-radius: var(--radius-nav);
  background: transparent;
  color: var(--color-graphite);
  font: inherit;
  font-size: var(--text-date);
  cursor: pointer;
}

.tab.is-active {
  background: var(--color-paper);
  color: var(--color-primary);
  font-weight: var(--weight-medium);
  box-shadow: var(--shadow-hairline-lift);
}

.group-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(270px, 1fr));
  gap: var(--space-12);
}

.group-card {
  display: grid;
  gap: 4px;
  padding: var(--space-16);
  border: 1px solid var(--color-hairline);
  border-radius: var(--radius-card);
  background: var(--color-paper);
  color: inherit;
  text-align: left;
  box-shadow: var(--shadow-hairline-lift);
  cursor: pointer;
}

.group-card:hover {
  border-color: var(--color-hairline-strong);
  background: var(--color-info-wash);
}

.group-key {
  color: var(--color-ash-gray);
  font-family: var(--font-mono);
  font-size: var(--text-date);
}

.group-name {
  color: var(--color-ink);
  font-size: 15px;
  font-weight: var(--weight-medium);
}

.group-counts {
  display: flex;
  flex-wrap: wrap;
  gap: 4px 10px;
  margin-top: 4px;
  color: var(--color-graphite);
  font-size: 11px;
}

.stage-mini {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
  margin-top: 8px;
}

.stage-mini span {
  padding: 1px 5px;
  border-radius: var(--radius-pill);
  background: var(--color-chip-gray);
  color: var(--color-ash-gray);
  font-size: 9px;
}

.summary-cards {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: var(--space-12);
  margin-bottom: var(--space-16);
}

.summary-card {
  display: grid;
  gap: 3px;
  padding: 14px var(--space-16);
  border: 1px solid var(--color-hairline);
  border-radius: var(--radius-card);
  background: var(--color-paper);
  box-shadow: var(--shadow-hairline-lift);
}

.summary-card span {
  color: var(--color-ash-gray);
  font-size: var(--text-label);
  text-transform: uppercase;
}

.summary-card strong {
  color: var(--color-ink);
  font-size: 24px;
  font-weight: var(--weight-w450);
}

.stage-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(180px, 1fr));
  gap: var(--space-10, 10px);
}

.stage-card {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr) auto;
  align-items: center;
  gap: 8px;
  padding: 12px 14px;
  border: 1px solid var(--color-hairline);
  border-radius: var(--radius-inner);
  background: var(--color-paper);
  color: inherit;
  text-decoration: none;
}

.stage-card:hover {
  border-color: var(--color-hairline-strong);
  background: var(--color-mist-panel);
}

.stage-code {
  color: var(--color-ash-gray);
  font-family: var(--font-mono);
  font-size: 10px;
}

.stage-name {
  color: var(--color-ink);
  font-size: var(--text-date);
}

.stage-card strong {
  color: var(--color-primary);
  font-size: 15px;
  font-weight: var(--weight-medium);
}

.state {
  padding: 28px 20px;
  color: var(--color-graphite);
  text-align: center;
}

.state-error {
  color: var(--color-danger-strong);
}

@media (max-width: 720px) {
  .list-head {
    align-items: flex-start;
    flex-direction: column;
  }

  .summary-cards {
    grid-template-columns: 1fr;
  }
}
</style>
