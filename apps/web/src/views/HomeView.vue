<script setup lang="ts">
import { useQuery } from '@tanstack/vue-query';
import { computed, ref } from 'vue';
import { useRouter } from 'vue-router';

import BrandMark from '../components/BrandMark.vue';
import { primaryRole, roleLabel, sortRoles } from '../lib/roles';
import { useAuthStore } from '../stores/auth';

type Readiness = {
  status: string;
  checks: Record<string, string>;
};

async function fetchReadiness(): Promise<Readiness> {
  const response = await fetch('/readyz');
  if (!response.ok) throw new Error(`readyz returned ${response.status}`);
  return (await response.json()) as Readiness;
}

const auth = useAuthStore();
const router = useRouter();

const {
  data: readiness,
  isPending,
  isError,
} = useQuery({
  queryKey: ['readiness'],
  queryFn: fetchReadiness,
  refetchInterval: 30_000,
  retry: 1,
});

const signingOut = ref(false);
// Display order only: the API decides access from permissions, never from the first role.
const roles = computed(() => sortRoles(auth.user?.roles ?? []));
const badgeRole = computed(() => primaryRole(roles.value));
const permissionCount = computed(() => auth.user?.permissions.length ?? 0);
const canCreate = computed(() => auth.hasPermission('casefile.create'));

async function signOut(): Promise<void> {
  if (signingOut.value) return;
  signingOut.value = true;
  await auth.signOut();
  await router.replace({ name: 'login' });
}
</script>

<template>
  <div class="shell">
    <header class="topbar">
      <div class="topbar-inner">
        <BrandMark compact />
        <nav aria-label="Primary">
          <a class="nav-link is-current" href="/" @click.prevent>Overview</a>
        </nav>
        <div class="account">
          <span class="account-name">{{ auth.user?.full_name }}</span>
          <span class="pill" :title="roles.map((role) => roleLabel(role)).join(', ')">
            {{ roleLabel(badgeRole ?? '') }}{{ roles.length > 1 ? ` +${String(roles.length - 1)}` : '' }}
          </span>
          <button class="btn btn-secondary btn-sm" type="button" :disabled="signingOut" @click="signOut">
            {{ signingOut ? 'Signing out…' : 'Sign out' }}
          </button>
        </div>
      </div>
    </header>

    <main class="page page-container">
      <div class="page-head">
        <div>
          <p class="eyebrow mono">Overview</p>
          <h1>Casefiles</h1>
          <p class="lede">
            The working queue for bodily-injury files. The shell and session are live; the casefile table arrives with
            the casefile module.
          </p>
        </div>
        <button
          class="btn btn-secondary"
          type="button"
          disabled
          :title="canCreate ? 'Casefile creation arrives in Phase 5' : 'Your role cannot create casefiles'"
        >
          New casefile
        </button>
      </div>

      <div class="layout">
        <section class="window" aria-labelledby="queue-title">
          <header class="window-head">
            <h2 id="queue-title">All casefiles</h2>
            <div class="tabs" aria-hidden="true">
              <span class="tab is-active">All</span>
              <span class="tab">Assigned</span>
              <span class="tab">Unassigned</span>
            </div>
            <span class="pill pill-quiet">Phase 5</span>
          </header>

          <div class="table" aria-hidden="true">
            <div class="table-head">
              <span>Reference</span>
              <span>Insured</span>
              <span>Phase</span>
              <span>Adjuster</span>
              <span>Updated</span>
            </div>
            <div v-for="row in 6" :key="row" class="table-row">
              <span class="bar bar-reference"></span>
              <span class="bar bar-insured"></span>
              <span class="bar bar-phase"></span>
              <span class="bar bar-adjuster"></span>
              <span class="bar bar-updated"></span>
            </div>
          </div>

          <p class="window-note">Six placeholder rows. No casefile data is loaded yet.</p>
        </section>

        <aside class="side">
          <section class="panel" aria-labelledby="session-title">
            <h2 id="session-title">Session</h2>
            <dl class="facts">
              <div>
                <dt>User</dt>
                <dd>{{ auth.user?.username }}</dd>
              </div>
              <div>
                <dt>Roles</dt>
                <dd>{{ roles.map((role) => roleLabel(role)).join(', ') || '—' }}</dd>
              </div>
              <div>
                <dt>Permissions</dt>
                <dd>{{ permissionCount }}</dd>
              </div>
            </dl>
            <p class="panel-note">Access token in memory · refresh in an httpOnly cookie · never localStorage.</p>
          </section>

          <section class="panel" aria-labelledby="system-title">
            <div class="panel-head">
              <h2 id="system-title">System</h2>
              <span class="status">
                <span class="dot" :class="{ ok: readiness?.status === 'ready', bad: isError }"></span>
                {{ isPending ? 'Checking' : isError ? 'Unreachable' : (readiness?.status ?? 'Unknown') }}
              </span>
            </div>
            <dl class="facts">
              <div>
                <dt>Database</dt>
                <dd>{{ readiness?.checks?.['db'] ?? '—' }}</dd>
              </div>
              <div>
                <dt>Polled</dt>
                <dd class="mono">every 30s</dd>
              </div>
            </dl>
          </section>
        </aside>
      </div>
    </main>

    <footer class="page-foot page-container">
      <span class="mono">Phase 3 shell</span>
      <span class="mono">UTC storage · Asia/Kuala_Lumpur display</span>
    </footer>
  </div>
</template>

<style scoped>
.shell {
  display: flex;
  flex-direction: column;
  min-height: 100dvh;
}

.topbar {
  position: sticky;
  top: 0;
  z-index: 10;
  background: rgba(255, 255, 255, 0.92);
  border-bottom: 1px solid var(--color-hairline);
  backdrop-filter: blur(8px);
}

.topbar-inner {
  display: flex;
  align-items: center;
  gap: var(--space-32);
  width: min(var(--page-max), 100% - 64px);
  height: 64px;
  margin-inline: auto;
}

nav {
  display: flex;
  gap: var(--space-4);
}

.nav-link {
  padding: 6px 10px;
  border-radius: var(--radius-nav);
  color: var(--color-graphite);
  font-size: var(--text-nav);
  font-weight: var(--weight-w450);
  text-decoration: none;
}

.nav-link:hover {
  background: var(--color-mist-panel);
}

.nav-link.is-current {
  background: var(--color-chip-gray);
  color: var(--color-ink);
}

.account {
  display: flex;
  align-items: center;
  gap: var(--space-12);
  margin-left: auto;
}

.account-name {
  font-size: var(--text-ui);
  font-weight: var(--weight-w450);
}

.pill {
  display: inline-flex;
  align-items: center;
  height: 22px;
  padding: 0 9px;
  border-radius: var(--radius-pill);
  background: var(--color-chip-gray);
  color: var(--color-graphite);
  font-size: 11px;
  font-weight: var(--weight-medium);
  text-transform: capitalize;
  white-space: nowrap;
}

.pill-quiet {
  margin-left: auto;
}

.btn-sm {
  height: 30px;
  padding: 0 var(--space-12);
}

.page {
  flex: 1;
  padding: var(--space-40) 0 var(--space-24);
}

.page-head {
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  gap: var(--space-24);
}

.eyebrow {
  color: var(--color-ash-gray);
  font-size: var(--text-label);
  letter-spacing: 0.5px;
  text-transform: uppercase;
}

.page-head h1 {
  margin-top: var(--space-6);
  font-size: var(--text-heading);
}

.lede {
  max-width: 66ch;
  margin-top: var(--space-6);
  color: var(--color-graphite);
  font-size: var(--text-ui);
  line-height: 1.54;
}

.layout {
  position: relative;
  display: grid;
  grid-template-columns: minmax(0, 1fr) 320px;
  align-items: start;
  gap: var(--space-24);
  margin-top: var(--space-32);
}

.layout::before {
  position: absolute;
  z-index: 0;
  inset: -24px 30% auto 0;
  height: 220px;
  background: var(--gradient-aurora);
  filter: blur(80px);
  opacity: 0.25;
  pointer-events: none;
  content: '';
}

.layout > * {
  position: relative;
  z-index: 1;
}

.window {
  overflow: hidden;
  border-radius: var(--radius-card);
  background: var(--color-paper);
  box-shadow:
    inset 0 0 0 1px rgba(0, 0, 0, 0.06),
    0 1px 2px rgba(0, 0, 0, 0.04);
}

.window-head {
  display: flex;
  align-items: center;
  gap: var(--space-16);
  padding: var(--space-16) var(--space-24);
  border-bottom: 1px solid var(--color-hairline);
}

.window-head h2 {
  font-size: var(--text-body);
  font-weight: var(--weight-medium);
  letter-spacing: 0;
  white-space: nowrap;
}

.tabs {
  display: flex;
  gap: 2px;
  padding: 2px;
  border-radius: 7px;
  background: var(--color-mist-panel);
}

.tab {
  padding: 4px 10px;
  border-radius: var(--radius-nav);
  color: var(--color-graphite);
  font-size: var(--text-date);
}

.tab.is-active {
  background: var(--color-paper);
  box-shadow: var(--shadow-hairline-lift);
  color: var(--color-ink);
}

.table {
  overflow-x: auto;
}

.table-head,
.table-row {
  display: grid;
  grid-template-columns: 1.1fr 1.6fr 1fr 1fr 0.8fr;
  align-items: center;
  gap: var(--space-16);
  min-width: 620px;
  padding: var(--space-12) var(--space-24);
}

.table-head {
  border-bottom: 1px solid var(--color-hairline);
  color: var(--color-ash-gray);
  font-size: var(--text-label);
  font-weight: var(--weight-medium);
  letter-spacing: 0.5px;
  text-transform: uppercase;
}

.table-row {
  border-bottom: 1px solid var(--color-hairline);
}

.table-row:last-child {
  border-bottom: 0;
}

.bar {
  height: 8px;
  border-radius: var(--radius-pill);
  background: var(--color-chip-gray);
}

.bar-reference {
  width: 58%;
}

.bar-insured {
  width: 74%;
}

.bar-phase {
  width: 48%;
}

.bar-adjuster {
  width: 62%;
}

.bar-updated {
  width: 40%;
}

.table-row:nth-child(2n) .bar-reference {
  width: 46%;
}

.table-row:nth-child(2n) .bar-insured {
  width: 60%;
}

.table-row:nth-child(3n) .bar-phase {
  width: 66%;
}

.window-note {
  padding: var(--space-12) var(--space-24) var(--space-16);
  border-top: 1px solid var(--color-hairline);
  color: var(--color-ash-gray);
  font-size: var(--text-date);
}

.side {
  display: grid;
  gap: var(--space-16);
}

.panel {
  padding: var(--space-16) var(--space-24);
  border-radius: var(--radius-card);
  background: var(--color-paper);
  box-shadow: inset 0 0 0 1px rgba(0, 0, 0, 0.06);
}

.panel h2 {
  font-size: var(--text-ui);
  font-weight: var(--weight-medium);
  letter-spacing: 0;
}

.panel-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-12);
}

.facts {
  display: grid;
  gap: var(--space-8);
  margin-top: var(--space-12);
}

.facts div {
  display: flex;
  justify-content: space-between;
  gap: var(--space-12);
  font-size: var(--text-date);
}

.facts dt {
  color: var(--color-ash-gray);
}

.facts dd {
  margin: 0;
  color: var(--color-ink);
  text-align: right;
}

.panel-note {
  margin-top: var(--space-12);
  padding-top: var(--space-12);
  border-top: 1px solid var(--color-hairline);
  color: var(--color-ash-gray);
  font-size: 11px;
  line-height: 1.5;
}

.status {
  display: inline-flex;
  align-items: center;
  gap: var(--space-6);
  color: var(--color-graphite);
  font-size: 11px;
  text-transform: capitalize;
}

.dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--color-fog-gray);
}

.dot.ok {
  background: var(--color-patch-green);
}

.dot.bad {
  background: var(--color-regression-tomato);
}

.page-foot {
  display: flex;
  justify-content: space-between;
  gap: var(--space-16);
  padding: var(--space-24) 0 var(--space-32);
  border-top: 1px solid var(--color-hairline);
  color: var(--color-ash-gray);
}

@media (max-width: 980px) {
  .layout {
    grid-template-columns: 1fr;
  }

  .side {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}

@media (max-width: 720px) {
  .topbar-inner {
    width: calc(100% - 32px);
    gap: var(--space-16);
  }

  .account-name {
    display: none;
  }

  .page-head {
    flex-direction: column;
    align-items: flex-start;
  }

  .tabs {
    display: none;
  }

  .table-head,
  .table-row {
    grid-template-columns: 1.1fr 1.6fr 1fr;
    min-width: 0;
  }

  .table-head span:nth-child(4),
  .table-head span:nth-child(5),
  .table-row .bar:nth-child(4),
  .table-row .bar:nth-child(5) {
    display: none;
  }

  .side {
    grid-template-columns: 1fr;
  }

  .page-foot {
    flex-direction: column;
    gap: var(--space-6);
  }
}

@media (max-width: 560px) {
  nav {
    display: none;
  }
}
</style>
