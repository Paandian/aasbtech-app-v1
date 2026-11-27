<script setup lang="ts">
import { useQuery } from '@tanstack/vue-query';
import { computed, ref, watch } from 'vue';
import { RouterLink } from 'vue-router';

import { exportAdminAudit, listAdminAudit } from '../../api/admin';
import { ApiError } from '../../api/client';
import AdminPageHeader from '../../components/AdminPageHeader.vue';
import AdminPanel from '../../components/AdminPanel.vue';
import AppDialog from '../../components/AppDialog.vue';
import { auditActionLabel, auditCode, auditEntityLabel, auditJson, auditSourceLabel } from '../../lib/audit';
import { formatQuantity, formatTimestamp } from '../../lib/format';
import { useAuthStore } from '../../stores/auth';

import type { AdminAuditListQuery, AdminAuditRow, AdminAuditSource, AdminAuditTab } from '@aasb/contracts';

const auth = useAuthStore();

const isSuper = computed(() => auth.user?.roles.includes('super_admin') ?? false);
const canOpenCasefile = computed(() => auth.hasPermission('casefile.read.all'));

const tab = ref<AdminAuditTab>('security');
const page = ref(1);
const pageSize = ref(50);
const order = ref<'newest' | 'oldest'>('newest');
const from = ref('');
const to = ref('');
const actor = ref('');
const code = ref('');
const entityType = ref('');
const entityId = ref('');
const casefile = ref('');
const source = ref<AdminAuditSource | ''>('');

const entityTypes = [
  'user',
  'branch',
  'department',
  'classification',
  'state',
  'district',
  'insurer',
  'handler',
  'tat-threshold',
  'document-type',
];

const hasFilters = computed(
  () =>
    from.value !== '' ||
    to.value !== '' ||
    actor.value !== '' ||
    code.value !== '' ||
    entityType.value !== '' ||
    entityId.value !== '' ||
    casefile.value !== '' ||
    source.value !== '',
);

watch(
  [from, to, actor, code, entityType, entityId, casefile, source, order],
  () => {
    page.value = 1;
  },
  { flush: 'post' },
);

watch(pageSize, () => {
  page.value = 1;
});

watch(tab, () => {
  page.value = 1;
  code.value = '';
  source.value = '';
  entityType.value = '';
  entityId.value = '';
  casefile.value = '';
});

const filters = computed<AdminAuditListQuery>(() => {
  const value: AdminAuditListQuery = {
    tab: tab.value,
    page: page.value,
    page_size: pageSize.value,
    order: order.value,
  };
  if (from.value) value.from = from.value;
  if (to.value) value.to = to.value;
  if (actor.value.trim()) value.actor = actor.value.trim();
  if (code.value.trim()) value.code = code.value.trim();
  if (tab.value === 'security') {
    if (entityType.value) value.entity_type = entityType.value;
    const id = Number(entityId.value);
    if (entityId.value !== '' && Number.isSafeInteger(id) && id > 0) value.entity_id = id;
  } else {
    if (casefile.value.trim()) value.casefile = casefile.value.trim();
    if (source.value) value.source = source.value;
  }
  return value;
});

const { data, isPending, isError, error, refetch, isFetching } = useQuery({
  queryKey: computed(() => ['admin', 'audit', filters.value]),
  queryFn: () => listAdminAudit(filters.value),
});

const rows = computed(() => data.value?.data ?? []);
const total = computed(() => data.value?.meta.total ?? 0);
const totalPages = computed(() => Math.max(1, Math.ceil(total.value / pageSize.value)));
const showingFrom = computed(() => (total.value === 0 ? 0 : (page.value - 1) * pageSize.value + 1));
const showingTo = computed(() => Math.min(page.value * pageSize.value, total.value));

const tabTitle = computed(() => (tab.value === 'security' ? 'Security & administration' : 'Casefile events'));

const errorMessage = computed(() => {
  const value = error.value;
  if (value instanceof ApiError && value.code === 'FORBIDDEN') {
    return 'Your role does not have access to the audit log.';
  }
  return value instanceof Error ? value.message : 'Could not load the audit log.';
});

function goToPage(target: number): void {
  page.value = Math.min(Math.max(1, target), totalPages.value);
}

function clearFilters(): void {
  from.value = '';
  to.value = '';
  actor.value = '';
  code.value = '';
  entityType.value = '';
  entityId.value = '';
  casefile.value = '';
  source.value = '';
  page.value = 1;
}

function actorLabel(row: AdminAuditRow): string {
  return row.actor_name ?? (row.actor_user_id === null ? 'System' : 'Former user');
}

/* Detail dialog ------------------------------------------------------------------------------------------------ */

const detail = ref<AdminAuditRow | null>(null);
const securityDetail = computed(() => (detail.value?.kind === 'security' ? detail.value : null));
const casefileDetail = computed(() => (detail.value?.kind === 'casefile' ? detail.value : null));

const detailTitle = computed(() => (detail.value ? auditActionLabel(detail.value) : 'Audit row'));
const detailSubtitle = computed(() => {
  const row = detail.value;
  if (!row) return '';
  return `${formatTimestamp(row.occurred_at)} · ${actorLabel(row)}`;
});

function openDetail(row: AdminAuditRow): void {
  detail.value = row;
}

function closeDetail(): void {
  detail.value = null;
}

/* Export ------------------------------------------------------------------------------------------------------- */

const exporting = ref(false);
const exportMessage = ref('');
const exportTone = ref<'success' | 'error'>('success');

function dateInKualaLumpur(): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kuala_Lumpur',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

async function exportCsv(): Promise<void> {
  if (exporting.value) return;
  exporting.value = true;
  exportMessage.value = '';
  try {
    const blob = await exportAdminAudit(filters.value);
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `audit-${tab.value}-${dateInKualaLumpur()}.csv`;
    document.body.append(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
    exportTone.value = 'success';
    exportMessage.value = 'Export prepared. It contains the latest 10,000 rows matching these filters.';
  } catch (value) {
    exportTone.value = 'error';
    exportMessage.value = value instanceof Error ? value.message : 'Could not export the audit log.';
  } finally {
    exporting.value = false;
  }
}
</script>

<template>
  <AdminPageHeader
    title="Global audit"
    lede="Security, administration and casefile events across the tenant. Read-only; sensitive values are redacted before they reach this page."
  />

  <div class="admin-stack">
    <div class="audit-tabs" role="tablist" aria-label="Audit feed">
      <button
        class="audit-tab"
        :class="{ 'is-current': tab === 'security' }"
        type="button"
        role="tab"
        aria-controls="audit-feed"
        :aria-selected="tab === 'security'"
        @click="tab = 'security'"
      >
        Security &amp; administration
      </button>
      <button
        class="audit-tab"
        :class="{ 'is-current': tab === 'casefile' }"
        type="button"
        role="tab"
        aria-controls="audit-feed"
        :aria-selected="tab === 'casefile'"
        @click="tab = 'casefile'"
      >
        Casefile events
      </button>
    </div>

    <div v-if="exportMessage" class="admin-banner" :class="`is-${exportTone}`" role="status">
      <span>{{ exportMessage }}</span>
      <button class="btn-link" type="button" @click="exportMessage = ''">Dismiss</button>
    </div>

    <div v-if="isError" class="admin-state is-error" role="alert">
      <p>{{ errorMessage }}</p>
      <div>
        <button class="btn btn-secondary btn-sm" type="button" @click="refetch()">Try again</button>
      </div>
    </div>

    <AdminPanel
      v-else
      id="audit-feed"
      role="tabpanel"
      :title="tabTitle"
      subtitle="Read-only. Click a row for the redacted before/after or event payload."
      icon="clipboard"
      tone="rose"
      flush
    >
      <template #badge>
        <span class="admin-chip">{{ isPending ? 'Loading…' : formatQuantity(total) + ' rows' }}</span>
      </template>

      <template v-if="isSuper" #actions>
        <button class="btn btn-secondary btn-sm" type="button" :disabled="exporting" @click="exportCsv">
          {{ exporting ? 'Preparing…' : 'Export CSV' }}
        </button>
      </template>

      <div class="admin-toolbar is-inset audit-toolbar">
        <label class="audit-filter">
          <span>From</span>
          <input v-model="from" class="input audit-date" type="date" aria-label="From date" />
        </label>
        <label class="audit-filter">
          <span>To</span>
          <input v-model="to" class="input audit-date" type="date" aria-label="To date" />
        </label>
        <label class="audit-filter">
          <span>Actor</span>
          <input
            v-model.lazy="actor"
            class="input audit-actor"
            type="search"
            placeholder="Username or name"
            aria-label="Filter by actor"
            autocomplete="off"
          />
        </label>
        <label class="audit-filter">
          <span>{{ tab === 'security' ? 'Action' : 'Event' }}</span>
          <input
            v-model.lazy="code"
            class="input audit-code"
            type="search"
            :placeholder="tab === 'security' ? 'AUTH_SIGNIN…' : 'CASE_EDITED…'"
            :aria-label="tab === 'security' ? 'Filter by action code' : 'Filter by event code'"
            autocomplete="off"
          />
        </label>

        <template v-if="tab === 'security'">
          <label class="audit-filter">
            <span>Entity</span>
            <select v-model="entityType" class="input admin-select audit-entity" aria-label="Filter by entity type">
              <option value="">All entities</option>
              <option v-for="type in entityTypes" :key="type" :value="type">{{ type }}</option>
            </select>
          </label>
          <label class="audit-filter">
            <span>Entity ID</span>
            <input
              v-model.lazy="entityId"
              class="input audit-id"
              type="number"
              min="1"
              placeholder="Any"
              aria-label="Filter by entity id"
            />
          </label>
        </template>

        <template v-else>
          <label class="audit-filter">
            <span>Casefile</span>
            <input
              v-model.lazy="casefile"
              class="input audit-casefile"
              type="search"
              placeholder="AA/TPBI/BI/236982/26/KL"
              aria-label="Filter by casefile reference"
              autocomplete="off"
            />
          </label>
          <label class="audit-filter">
            <span>Source</span>
            <select v-model="source" class="input admin-select audit-source-select" aria-label="Filter by source">
              <option value="">All sources</option>
              <option value="API">API</option>
              <option value="MIGRATION">Migration</option>
              <option value="SYSTEM">System</option>
            </select>
          </label>
        </template>

        <label class="audit-filter">
          <span>Order</span>
          <select v-model="order" class="input admin-select audit-order" aria-label="Sort audit rows">
            <option value="newest">Newest first</option>
            <option value="oldest">Oldest first</option>
          </select>
        </label>

        <button v-if="hasFilters" class="btn btn-secondary btn-sm audit-clear" type="button" @click="clearFilters">
          Clear filters
        </button>
      </div>

      <div class="admin-table-wrap" :class="{ 'is-busy': isFetching }">
        <table class="admin-table audit-table">
          <colgroup>
            <col style="width: 16%" />
            <col style="width: 14%" />
            <col style="width: 18%" />
            <col style="width: 20%" />
            <col style="width: 26%" />
            <col style="width: 6%" />
          </colgroup>
          <thead>
            <tr>
              <th scope="col">Occurred</th>
              <th scope="col">Actor</th>
              <th scope="col">Action / event</th>
              <th scope="col">{{ tab === 'security' ? 'Entity' : 'Casefile' }}</th>
              <th scope="col">Summary</th>
              <th scope="col">Source</th>
            </tr>
          </thead>

          <tbody v-if="isPending">
            <tr v-for="index in 6" :key="index" aria-hidden="true">
              <td colspan="6"><span class="admin-skeleton" style="width: 70%"></span></td>
            </tr>
          </tbody>

          <tbody v-else-if="rows.length === 0">
            <tr>
              <td colspan="6" class="admin-empty">
                No audit rows match these filters.
                <button v-if="hasFilters" class="btn-link" type="button" @click="clearFilters">Clear filters</button>
              </td>
            </tr>
          </tbody>

          <tbody v-else>
            <tr
              v-for="row in rows"
              :key="`${row.kind}-${String(row.id)}`"
              tabindex="0"
              @click="openDetail(row)"
              @keydown.enter="openDetail(row)"
            >
              <td data-label="Occurred" class="audit-when">{{ formatTimestamp(row.occurred_at) }}</td>
              <td data-label="Actor">{{ actorLabel(row) }}</td>
              <td data-label="Action / event">
                <div class="cell-strong">{{ auditActionLabel(row) }}</div>
                <div class="audit-code-text">{{ auditCode(row) }}</div>
              </td>
              <td :data-label="tab === 'security' ? 'Entity' : 'Casefile'">
                <RouterLink
                  v-if="row.kind === 'casefile' && canOpenCasefile"
                  class="audit-entity-link"
                  :to="{ name: 'casefile', params: { id: row.casefile_id } }"
                  @click.stop
                  @keydown.stop
                >
                  {{ row.casefile_reference }}
                </RouterLink>
                <span v-else class="audit-entity-link">{{ auditEntityLabel(row) }}</span>
              </td>
              <td data-label="Summary" class="audit-summary">{{ row.summary ?? '—' }}</td>
              <td data-label="Source">
                <span class="audit-source" :class="`is-${row.source.toLowerCase()}`">
                  {{ auditSourceLabel(row.source) }}
                </span>
              </td>
            </tr>
          </tbody>
        </table>
      </div>

      <template #footer>
        <div class="admin-footer">
          <span>{{ formatQuantity(showingFrom) }}–{{ formatQuantity(showingTo) }} of {{ formatQuantity(total) }}</span>
          <div class="admin-pager">
            <label class="page-size">
              <span>Rows</span>
              <select v-model.number="pageSize" class="input input-size">
                <option :value="25">25</option>
                <option :value="50">50</option>
                <option :value="100">100</option>
              </select>
            </label>
            <button class="btn btn-secondary btn-xs" type="button" :disabled="page <= 1" @click="goToPage(1)">
              « First
            </button>
            <button class="btn btn-secondary btn-xs" type="button" :disabled="page <= 1" @click="goToPage(page - 1)">
              Previous
            </button>
            <span class="page-label">Page {{ page }} of {{ totalPages }}</span>
            <button
              class="btn btn-secondary btn-xs"
              type="button"
              :disabled="page >= totalPages"
              @click="goToPage(page + 1)"
            >
              Next
            </button>
            <button
              class="btn btn-secondary btn-xs"
              type="button"
              :disabled="page >= totalPages"
              @click="goToPage(totalPages)"
            >
              Last »
            </button>
          </div>
        </div>
      </template>
    </AdminPanel>
  </div>

  <AppDialog v-if="detail" :title="detailTitle" :subtitle="detailSubtitle" tone="info" wide @close="closeDetail">
    <section class="admin-form-section tone-rose">
      <header class="admin-form-section-head">
        <h3>Event</h3>
        <span class="form-note">Read-only</span>
      </header>
      <div class="admin-form-section-body">
        <dl class="audit-facts">
          <dt>Actor</dt>
          <dd>{{ actorLabel(detail) }}</dd>
          <dt>Occurred</dt>
          <dd>{{ formatTimestamp(detail.occurred_at) }}</dd>
          <dt>Entity</dt>
          <dd>{{ auditEntityLabel(detail) }}</dd>
          <dt>Source</dt>
          <dd>{{ auditSourceLabel(detail.source) }}</dd>
          <template v-if="securityDetail">
            <dt>IP address</dt>
            <dd>{{ securityDetail.ip ?? '—' }}</dd>
            <dt>User agent</dt>
            <dd class="mono audit-agent">{{ securityDetail.user_agent ?? '—' }}</dd>
          </template>
          <template v-if="casefileDetail">
            <dt>Phase</dt>
            <dd>{{ casefileDetail.phase_from ?? '—' }} → {{ casefileDetail.phase_to ?? '—' }}</dd>
            <dt>State</dt>
            <dd>{{ casefileDetail.state_from ?? '—' }} → {{ casefileDetail.state_to ?? '—' }}</dd>
          </template>
        </dl>
      </div>
    </section>

    <section v-if="securityDetail" class="admin-form-section tone-blue">
      <header class="admin-form-section-head">
        <h3>Before / after</h3>
        <span class="form-note">Sensitive values redacted</span>
      </header>
      <div class="admin-form-section-body audit-diff-body">
        <div v-if="securityDetail.before !== null">
          <span class="audit-diff-label">Before</span>
          <pre class="audit-diff">{{ auditJson(securityDetail.before) }}</pre>
        </div>
        <div v-if="securityDetail.after !== null">
          <span class="audit-diff-label">After</span>
          <pre class="audit-diff">{{ auditJson(securityDetail.after) }}</pre>
        </div>
        <p v-if="securityDetail.before === null && securityDetail.after === null" class="form-note">
          No structured detail was recorded for this event.
        </p>
      </div>
    </section>

    <section v-if="casefileDetail" class="admin-form-section tone-blue">
      <header class="admin-form-section-head">
        <h3>Event payload</h3>
        <span class="form-note">Sensitive values redacted</span>
      </header>
      <div class="admin-form-section-body">
        <pre v-if="casefileDetail.payload !== null" class="audit-diff">{{ auditJson(casefileDetail.payload) }}</pre>
        <p v-else class="form-note">No payload was recorded for this event.</p>
      </div>
    </section>

    <p class="form-note">
      The server redacts passwords, secrets, tokens, NRIC values and credentials before serialising this dialog.
    </p>
  </AppDialog>
</template>

<style scoped>
.audit-tabs {
  display: inline-flex;
  flex-wrap: wrap;
  gap: 2px;
  justify-self: start;
  padding: 3px;
  border: 1px solid var(--color-hairline);
  border-radius: var(--radius-inner);
  background: var(--color-mist-panel);
}

.audit-tab {
  height: 32px;
  padding: 0 12px;
  border: 0;
  border-radius: 7px;
  background: none;
  color: var(--color-graphite);
  font-size: var(--text-ui);
  font-weight: var(--weight-medium);
  cursor: pointer;
  transition:
    background 140ms var(--ease-out),
    color 140ms var(--ease-out);
}

.audit-tab:hover {
  color: var(--color-ink);
}

.audit-tab.is-current {
  background: var(--color-paper);
  box-shadow: var(--shadow-hairline-lift);
  color: var(--color-primary);
}

.audit-toolbar {
  row-gap: 6px;
}

.audit-filter {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}

.audit-filter > span {
  color: var(--color-ash-gray);
  font-size: 9px;
  font-weight: var(--weight-medium);
  letter-spacing: 0.45px;
  text-transform: uppercase;
  white-space: nowrap;
}

.audit-filter .input {
  height: 30px;
  font-size: 12px;
}

.audit-date {
  width: 132px;
}

.audit-actor {
  width: 170px;
}

.audit-code {
  width: 150px;
}

.audit-entity,
.audit-source-select,
.audit-order {
  width: auto;
  min-width: 128px;
}

.audit-id {
  width: 92px;
}

.audit-casefile {
  width: 210px;
}

.audit-clear {
  margin-left: auto;
}

.audit-table {
  min-width: 900px;
}

.audit-when {
  white-space: nowrap;
}

.audit-code-text {
  margin-top: 1px;
  color: var(--color-ash-gray);
  font-family: var(--font-mono);
  font-size: 10px;
}

.audit-entity-link {
  color: var(--color-primary);
  text-decoration: none;
}

.audit-entity-link:hover {
  text-decoration: underline;
}

.audit-summary {
  max-width: 320px;
  overflow-wrap: anywhere;
}

.audit-source {
  display: inline-flex;
  align-items: center;
  height: 19px;
  padding: 0 7px;
  border-radius: var(--radius-pill);
  font-size: 10px;
  font-weight: var(--weight-medium);
  letter-spacing: 0.3px;
  text-transform: uppercase;
}

.audit-source.is-api {
  background: var(--color-info-wash);
  color: var(--color-primary);
}

.audit-source.is-migration {
  background: var(--color-chip-gray);
  color: var(--color-graphite);
}

.audit-source.is-system {
  background: var(--color-warning-wash);
  color: var(--color-warning-strong);
}

.audit-facts {
  display: grid;
  grid-template-columns: 140px minmax(0, 1fr);
  gap: 0;
  margin: 0;
}

.audit-facts dt,
.audit-facts dd {
  padding: 6px 0;
  border-bottom: 1px solid var(--color-hairline);
  margin: 0;
  font-size: var(--text-date);
}

.audit-facts dt {
  color: var(--color-ash-gray);
}

.audit-facts dd {
  color: var(--color-ink);
  overflow-wrap: anywhere;
}

.audit-facts > :nth-last-child(-n + 2) {
  border-bottom: 0;
}

.audit-agent {
  font-family: var(--font-mono);
  font-size: 11px;
}

.audit-diff-body {
  gap: var(--space-10);
}

.audit-diff-label {
  display: block;
  margin-bottom: 4px;
  color: var(--color-graphite);
  font-size: var(--text-label);
  font-weight: var(--weight-medium);
  letter-spacing: 0.5px;
  text-transform: uppercase;
}

.audit-diff {
  max-height: 280px;
  overflow: auto;
  padding: var(--space-10) var(--space-12);
  border: 1px solid var(--color-hairline);
  border-radius: var(--radius-inner);
  margin: 0;
  background: var(--color-mist-panel);
  color: var(--color-ink);
  font-family: var(--font-mono);
  font-size: 11px;
  line-height: 1.5;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}

.input-size {
  width: 66px;
  height: 26px;
  padding: 0 4px;
  font-size: 11px;
}

.page-size {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}

.page-label {
  padding: 0 6px;
  white-space: nowrap;
}

.admin-table-wrap.is-busy {
  opacity: 0.65;
  transition: opacity 120ms ease;
}

@media (max-width: 900px) {
  .audit-filter {
    flex: 1 1 180px;
  }

  .audit-filter .input,
  .audit-date,
  .audit-actor,
  .audit-code,
  .audit-id,
  .audit-casefile {
    width: 100%;
  }

  .audit-clear {
    margin-left: 0;
  }
}

@media (max-width: 820px) {
  .audit-table thead {
    display: none;
  }

  .audit-table {
    min-width: 0;
  }

  .audit-table td:first-child {
    display: block;
  }
}

@media (max-width: 640px) {
  .audit-facts {
    grid-template-columns: minmax(0, 1fr);
  }

  .audit-facts dt {
    padding-bottom: 0;
    border-bottom: 0;
  }
}
</style>
