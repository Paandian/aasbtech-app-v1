<script setup lang="ts">
import { computed, ref } from 'vue';
import { useRouter } from 'vue-router';

import { primaryRole, roleLabel, sortRoles } from '../lib/roles';
import { useAuthStore } from '../stores/auth';

import BrandMark from './BrandMark.vue';

const auth = useAuthStore();
const router = useRouter();

const signingOut = ref(false);
const roles = computed(() => sortRoles(auth.user?.roles ?? []));
const badgeRole = computed(() => primaryRole(roles.value));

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
          <RouterLink class="nav-link" :to="{ name: 'casefiles' }" active-class="is-current">Casefiles</RouterLink>
        </nav>
        <div class="account">
          <span class="account-name">{{ auth.user?.username ?? auth.user?.full_name }}</span>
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
      <slot />
    </main>

    <footer class="page-foot page-container">
      <span class="mono">AASB V4</span>
      <span class="mono">Times shown in Malaysia time (UTC+8)</span>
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
  color: var(--color-ink);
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

.btn-sm {
  height: 30px;
  padding: 0 var(--space-12);
}

.page {
  flex: 1;
  padding: var(--space-40) 0 var(--space-24);
}

.page-foot {
  display: flex;
  justify-content: space-between;
  gap: var(--space-16);
  padding: var(--space-24) 0 var(--space-32);
  border-top: 1px solid var(--color-hairline);
  color: var(--color-ash-gray);
}

@media (max-width: 720px) {
  .topbar-inner {
    width: calc(100% - 32px);
    gap: var(--space-16);
  }

  .account-name {
    display: none;
  }

  .page-foot {
    flex-direction: column;
    gap: var(--space-6);
  }
}
</style>
