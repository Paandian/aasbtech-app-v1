<script setup lang="ts">
import { useQuery } from '@tanstack/vue-query';
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import { RouterLink } from 'vue-router';

import { getCasefileStats, listCasefiles } from '../api/casefiles';
import AppDialog from '../components/AppDialog.vue';
import AppShell from '../components/AppShell.vue';
import StagePill from '../components/StagePill.vue';
import { formatBusinessDate, formatQuantity } from '../lib/format';
import { useAuthStore } from '../stores/auth';

import type { CasefileSummary } from '@aasb/contracts';

const auth = useAuthStore();

const statsQuery = useQuery({ queryKey: ['casefiles', 'stats'], queryFn: getCasefileStats });
const attentionQuery = useQuery({
  queryKey: ['casefiles', 'welcome', 'attention'],
  queryFn: () => listCasefiles({ sort: 'tat', page_size: 20 }),
});

const stats = computed(() => statsQuery.data.value ?? null);
const attentionRows = computed(() => attentionQuery.data.value?.data ?? []);
const overdueRows = computed(() => attentionRows.value.filter((row) => row.tat_state === 'overdue').slice(0, 6));
const alertRows = computed(() =>
  attentionRows.value.filter((row) => row.tat_state === 'overdue' || row.tat_state === 'alert').slice(0, 6),
);

const firstName = computed(() => {
  const name = auth.user?.full_name || auth.user?.username || 'there';
  return name.trim().split(/\s+/)[0] ?? name;
});

function greeting(): string {
  const hour = Number(
    new Intl.DateTimeFormat('en-GB', { hour: '2-digit', hour12: false, timeZone: 'Asia/Kuala_Lumpur' }).format(
      new Date(),
    ),
  );
  if (hour < 12) return 'Good morning';
  if (hour < 18) return 'Good afternoon';
  return 'Good evening';
}

const todayLabel = new Intl.DateTimeFormat('en-GB', {
  weekday: 'long',
  day: 'numeric',
  month: 'long',
  year: 'numeric',
  timeZone: 'Asia/Kuala_Lumpur',
}).format(new Date());

const canClaims = computed(() => auth.hasPermission('claim.read.own') || auth.hasPermission('claim.read.all'));
const canReports = computed(() => auth.hasPermission('report.view'));

/* The TAT alert is sequenced before the bell: Welcome reserves the login overlay, the bell waits for this page to
   release it, and only then opens its unread panel. */
const userId = auth.user?.id ?? 0;
const announcedKey = `aasb.tat.announced.${String(userId)}`;
const pendingKey = `aasb.tat.pending.${String(userId)}`;
const tatDialog = ref(false);

function reserveOverlay(): void {
  try {
    if (!hasAnnounced()) sessionStorage.setItem(pendingKey, '1');
  } catch {
    // Storage can be disabled; the page still works without the once-per-session guard.
  }
}

function hasAnnounced(): boolean {
  try {
    return sessionStorage.getItem(announcedKey) === '1';
  } catch {
    return false;
  }
}

function releaseOverlay(): void {
  try {
    sessionStorage.removeItem(pendingKey);
  } catch {
    // Ignore storage failures.
  }
  window.dispatchEvent(new CustomEvent('aasb:tat-dialog-closed'));
}

function closeTatDialog(): void {
  try {
    sessionStorage.setItem(announcedKey, '1');
  } catch {
    // Ignore storage failures.
  }
  tatDialog.value = false;
  releaseOverlay();
}

reserveOverlay();

watch(
  statsQuery.data,
  (value) => {
    if (!value) return;
    if (value.tat_total > 0 && !hasAnnounced()) {
      tatDialog.value = true;
      return;
    }
    releaseOverlay();
  },
  { immediate: true },
);

watch(statsQuery.isError, (failed) => {
  if (failed) releaseOverlay();
});

onBeforeUnmount(() => {
  if (tatDialog.value) closeTatDialog();
});

function rowTone(row: CasefileSummary): string {
  return row.tat_state === 'overdue' ? 'is-overdue' : 'is-alert';
}
</script>

<template>
  <AppShell>
    <section class="welcome-head">
      <div>
        <p class="eyebrow">{{ todayLabel }}</p>
        <h1>{{ greeting() }}, {{ firstName }}</h1>
        <p class="lede">
          Here is the current TAT position. Alert-level files are approaching their maximum; max/overdue files have
          reached or passed it.
        </p>
      </div>
      <RouterLink class="btn btn-primary" :to="{ name: 'casefiles' }">Open casefiles</RouterLink>
    </section>

    <section class="welcome-cards" aria-label="Queue summary">
      <RouterLink class="welcome-card" :to="{ name: 'casefiles' }">
        <span class="welcome-card-label">Active files</span>
        <strong>{{ stats ? formatQuantity(stats.active) : '—' }}</strong>
        <span>Working queue</span>
      </RouterLink>
      <RouterLink class="welcome-card" :to="{ name: 'casefiles' }">
        <span class="welcome-card-label">Archived</span>
        <strong>{{ stats ? formatQuantity(stats.archived) : '—' }}</strong>
        <span>Closed and cancelled</span>
      </RouterLink>
      <RouterLink class="welcome-card is-alert" :to="{ name: 'casefiles' }">
        <span class="welcome-card-label">Alert level</span>
        <strong>{{ stats ? formatQuantity(stats.tat_alert) : '—' }}</strong>
        <span>Approaching maximum TAT</span>
      </RouterLink>
      <RouterLink class="welcome-card is-overdue" :to="{ name: 'casefiles' }">
        <span class="welcome-card-label">Max / overdue</span>
        <strong>{{ stats ? formatQuantity(stats.tat_overdue) : '—' }}</strong>
        <span>At or past maximum TAT</span>
      </RouterLink>
      <RouterLink class="welcome-card" :to="{ name: 'casefiles' }">
        <span class="welcome-card-label">New / pending docs</span>
        <strong>{{ stats ? formatQuantity(stats.new_pending) : '—' }}</strong>
        <span>Awaiting documents</span>
      </RouterLink>
    </section>

    <div class="welcome-grid">
      <section class="welcome-panel" aria-labelledby="overdue-heading">
        <header class="panel-head">
          <div>
            <h2 id="overdue-heading">Overdue cases</h2>
            <p>Highest-risk files in your current scope.</p>
          </div>
          <RouterLink class="btn-link" :to="{ name: 'casefiles' }">Open queue</RouterLink>
        </header>

        <div v-if="attentionQuery.isPending.value" class="panel-state">Loading TAT attention.</div>
        <div v-else-if="overdueRows.length === 0" class="no-overdue">
          <span class="success-mark">✓</span>
          <div>
            <strong>No overdue cases</strong>
            <p>Every active file is still within its TAT.</p>
          </div>
        </div>
        <ul v-else class="attention-list">
          <li v-for="row in overdueRows" :key="row.id">
            <RouterLink class="attention-row" :to="{ name: 'casefile', params: { id: row.id } }">
              <span class="attention-main">
                <span class="attention-ref mono">{{ row.reference }}</span>
                <span class="attention-name">{{ row.insured_name ?? 'Unnamed file' }}</span>
              </span>
              <span class="attention-meta">
                <StagePill :code="row.legacy_stage" short />
                <span class="tat-pill" :class="rowTone(row)">{{ row.days_open }} days</span>
                <span class="attention-branch">{{ row.branch_name ?? 'No branch' }}</span>
                <span class="attention-doa">{{ formatBusinessDate(row.received_at) }}</span>
              </span>
            </RouterLink>
          </li>
        </ul>
      </section>

      <aside class="welcome-side">
        <section class="welcome-panel">
          <header class="panel-head">
            <div>
              <h2>Quick links</h2>
              <p>Jump to the work that needs you.</p>
            </div>
          </header>
          <div class="quick-links">
            <RouterLink class="quick-link" :to="{ name: 'casefiles' }">Casefiles <span>Working queue</span></RouterLink>
            <RouterLink v-if="canClaims" class="quick-link" :to="{ name: 'claims' }">
              Claims <span>Monthly claims</span>
            </RouterLink>
            <RouterLink v-if="canReports" class="quick-link" :to="{ name: 'reports' }">
              Reports <span>Compliance reports</span>
            </RouterLink>
            <RouterLink class="quick-link" :to="{ name: 'profile' }">
              My profile <span>Contact and security</span>
            </RouterLink>
          </div>
        </section>

        <section class="welcome-panel welcome-note">
          <h2>How TAT is counted</h2>
          <p>
            TAT uses the effective insurer and classification threshold. Alert is at or after the alert day; max is at
            or after the maximum day. A closed or cancelled file stops counting.
          </p>
        </section>
      </aside>
    </div>

    <AppDialog v-if="tatDialog" title="TAT attention" tone="warning" @close="closeTatDialog">
      <p class="dialog-note">
        {{ stats?.tat_total ?? 0 }} file{{ (stats?.tat_total ?? 0) === 1 ? '' : 's' }} need attention:
        {{ stats?.tat_overdue ?? 0 }} at/past maximum and {{ stats?.tat_alert ?? 0 }} at alert level.
      </p>
      <ul v-if="alertRows.length > 0" class="attention-list dialog-list">
        <li v-for="row in alertRows" :key="row.id">
          <RouterLink class="attention-row" :to="{ name: 'casefile', params: { id: row.id } }">
            <span class="attention-main">
              <span class="attention-ref mono">{{ row.reference }}</span>
              <span class="attention-name">{{ row.insured_name ?? 'Unnamed file' }}</span>
            </span>
            <span class="attention-meta">
              <span class="tat-pill" :class="rowTone(row)">{{ row.days_open }} days</span>
              <span class="attention-branch">{{ row.branch_name ?? 'No branch' }}</span>
            </span>
          </RouterLink>
        </li>
      </ul>
      <template #footer>
        <button class="btn btn-secondary btn-sm" type="button" @click="closeTatDialog">Dismiss</button>
        <RouterLink class="btn btn-primary btn-sm" :to="{ name: 'casefiles' }" @click="closeTatDialog">
          Open casefiles
        </RouterLink>
      </template>
    </AppDialog>
  </AppShell>
</template>

<style scoped>
.welcome-head {
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  gap: var(--space-24);
  margin-bottom: var(--space-24);
}

.eyebrow {
  margin: 0 0 6px;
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
  letter-spacing: -0.7px;
}

.lede {
  max-width: 680px;
  margin: 8px 0 0;
  color: var(--color-graphite);
  font-size: var(--text-ui);
}

.welcome-cards {
  display: grid;
  grid-template-columns: repeat(5, minmax(0, 1fr));
  gap: var(--space-12);
  margin-bottom: var(--space-16);
}

.welcome-card {
  display: grid;
  gap: 4px;
  padding: 14px var(--space-16);
  border: 1px solid var(--color-hairline);
  border-radius: var(--radius-card);
  background: var(--color-paper);
  color: var(--color-graphite);
  font-size: var(--text-date);
  text-decoration: none;
  box-shadow: var(--shadow-hairline-lift);
}

.welcome-card:hover {
  border-color: var(--color-hairline-strong);
}

.welcome-card-label {
  color: var(--color-ash-gray);
  font-size: var(--text-label);
  text-transform: uppercase;
}

.welcome-card strong {
  color: var(--color-ink);
  font-size: 24px;
  font-weight: var(--weight-w450);
  line-height: 1.1;
}

.welcome-card.is-alert strong {
  color: var(--color-warning-strong);
}

.welcome-card.is-overdue strong {
  color: var(--color-danger-strong);
}

.welcome-grid {
  display: grid;
  grid-template-columns: minmax(0, 1.55fr) minmax(280px, 0.75fr);
  align-items: start;
  gap: var(--space-16);
}

.welcome-side {
  display: grid;
  gap: var(--space-16);
}

.welcome-panel {
  padding: var(--space-22);
  border: 1px solid var(--color-hairline);
  border-radius: var(--radius-card);
  background: var(--color-paper);
  box-shadow: var(--shadow-hairline-lift);
}

.panel-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: var(--space-12);
  margin-bottom: var(--space-16);
}

.panel-head h2,
.welcome-note h2 {
  margin: 0;
  color: var(--color-ink);
  font-size: 15px;
  font-weight: var(--weight-medium);
}

.panel-head p,
.welcome-note p {
  margin: 4px 0 0;
  color: var(--color-ash-gray);
  font-size: var(--text-date);
  line-height: 1.45;
}

.panel-state {
  padding: 20px 0;
  color: var(--color-graphite);
  font-size: var(--text-ui);
}

.no-overdue {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 18px;
  border-radius: var(--radius-inner);
  background: var(--color-success-wash);
  color: var(--color-success);
}

.success-mark {
  display: grid;
  width: 30px;
  height: 30px;
  flex: none;
  place-items: center;
  border-radius: 50%;
  background: var(--color-paper);
  font-size: 16px;
}

.no-overdue strong {
  font-size: var(--text-ui);
}

.no-overdue p {
  margin: 2px 0 0;
  color: var(--color-graphite);
  font-size: var(--text-date);
}

.attention-list {
  display: grid;
  margin: 0;
  padding: 0;
  list-style: none;
}

.attention-list li + li {
  border-top: 1px solid var(--color-hairline);
}

.attention-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-16);
  padding: 11px 4px;
  color: inherit;
  text-decoration: none;
}

.attention-row:hover {
  background: var(--color-info-wash);
}

.attention-main {
  display: grid;
  min-width: 0;
  gap: 2px;
}

.attention-ref {
  color: var(--color-primary);
  font-size: var(--text-date);
}

.attention-name {
  overflow: hidden;
  color: var(--color-graphite);
  font-size: 11px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.attention-meta {
  display: flex;
  align-items: center;
  gap: 8px;
  flex: none;
}

.tat-pill {
  display: inline-flex;
  padding: 2px 7px;
  border-radius: var(--radius-pill);
  font-size: 10px;
  font-weight: var(--weight-medium);
  white-space: nowrap;
}

.tat-pill.is-alert {
  background: var(--color-warning-wash);
  color: var(--color-warning-strong);
}

.tat-pill.is-overdue {
  background: var(--color-danger-wash);
  color: var(--color-danger-strong);
}

.attention-branch,
.attention-doa {
  color: var(--color-ash-gray);
  font-size: 11px;
}

.quick-links {
  display: grid;
  gap: 6px;
}

.quick-link {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 10px 12px;
  border: 1px solid var(--color-hairline);
  border-radius: var(--radius-inner);
  color: var(--color-ink);
  font-size: var(--text-ui);
  text-decoration: none;
}

.quick-link:hover {
  border-color: var(--color-hairline-strong);
  background: var(--color-mist-panel);
}

.quick-link span {
  color: var(--color-ash-gray);
  font-size: var(--text-date);
}

.welcome-note {
  background: var(--color-mist-panel);
}

.dialog-list {
  max-height: 44vh;
  overflow-y: auto;
  margin-top: var(--space-12);
}

@media (max-width: 1050px) {
  .welcome-cards {
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }

  .welcome-grid {
    grid-template-columns: 1fr;
  }

  .welcome-side {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}

@media (max-width: 720px) {
  .welcome-head {
    align-items: flex-start;
    flex-direction: column;
  }

  .welcome-cards {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }

  .welcome-side {
    grid-template-columns: 1fr;
  }

  .attention-row {
    align-items: flex-start;
    flex-direction: column;
    gap: 6px;
  }

  .attention-meta {
    flex-wrap: wrap;
  }
}
</style>
