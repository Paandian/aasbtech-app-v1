<script setup lang="ts">
import { computed, ref } from 'vue';
import { RouterLink, useRoute, useRouter } from 'vue-router';

import { primaryRole, roleLabel, sortRoles } from '../lib/roles';
import { useAuthStore } from '../stores/auth';

import ProductBrand from './ProductBrand.vue';

const auth = useAuthStore();
const route = useRoute();
const router = useRouter();

const signingOut = ref(false);
const roles = computed(() => sortRoles(auth.user?.roles ?? []));
const badgeRole = computed(() => primaryRole(roles.value));

/**
 * Top-level destinations. Reports and the admin dashboard will be added here; the admin dashboard's own sections
 * (users, reference data, …) belong in a SideNav passed to AppShell, not in this global menu.
 */
const navItems = [
  {
    label: 'Casefiles',
    to: { name: 'casefiles' },
    matches: ['casefiles', 'casefile'],
  },
];

function isCurrent(matches: string[]): boolean {
  return matches.includes(String(route.name));
}

async function signOut(): Promise<void> {
  if (signingOut.value) return;
  signingOut.value = true;
  await auth.signOut();
  await router.replace({ name: 'login' });
}
</script>

<template>
  <header class="topbar">
    <div class="topbar-inner">
      <RouterLink class="brand-link" :to="{ name: 'casefiles' }" aria-label="ADJors casefiles">
        <ProductBrand />
      </RouterLink>

      <nav class="nav" aria-label="Primary">
        <RouterLink
          v-for="item in navItems"
          :key="item.label"
          class="nav-link"
          :class="{ 'is-current': isCurrent(item.matches) }"
          :to="item.to"
        >
          {{ item.label }}
        </RouterLink>
      </nav>

      <div class="account">
        <span class="account-name">{{ auth.user?.username ?? auth.user?.full_name }}</span>
        <span class="role-pill" :title="roles.map((role) => roleLabel(role)).join(', ')">
          {{ roleLabel(badgeRole ?? '') }}{{ roles.length > 1 ? ` +${String(roles.length - 1)}` : '' }}
        </span>
        <button class="btn btn-secondary btn-sm" type="button" :disabled="signingOut" @click="signOut">
          {{ signingOut ? 'Signing out…' : 'Sign out' }}
        </button>
      </div>
    </div>
  </header>
</template>

<style scoped>
.topbar {
  position: sticky;
  z-index: 30;
  top: 0;
  border-bottom: 1px solid var(--color-hairline);
  background: rgba(255, 255, 255, 0.94);
  backdrop-filter: blur(12px);
}

.topbar-inner {
  display: flex;
  align-items: center;
  gap: var(--space-24);
  width: min(var(--page-max), 100% - 48px);
  height: 64px;
  margin-inline: auto;
}

.brand-link {
  color: inherit;
  text-decoration: none;
}

.nav {
  display: flex;
  align-items: center;
  gap: 2px;
  margin-inline: auto;
}

.nav-link {
  display: inline-flex;
  align-items: center;
  height: 28px;
  padding: 0 8px;
  border-radius: var(--radius-nav);
  color: var(--color-graphite);
  font-size: var(--text-nav);
  font-weight: var(--weight-w450);
  text-decoration: none;
  transition:
    background 160ms var(--ease-out),
    color 160ms var(--ease-out);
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
  gap: var(--space-10);
}

.account-name {
  color: var(--color-graphite);
  font-size: var(--text-date);
}

.role-pill {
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

@media (max-width: 760px) {
  .topbar-inner {
    width: calc(100% - 32px);
    gap: var(--space-12);
  }

  .account-name,
  .role-pill {
    display: none;
  }
}
</style>
