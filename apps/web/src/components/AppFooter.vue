<script setup lang="ts">
import { computed } from 'vue';

import aasbLogo from '../assets/brand/aasb-logo.svg';
import meritLogo from '../assets/brand/merit-logo.svg';
import { useTenantBranding } from '../composables/useTenantBranding';

withDefaults(defineProps<{ narrow?: boolean }>(), { narrow: false });

/**
 * The firm that owns this workspace, not the product. The session carries the tenant once signed in; the sign-in pages
 * read the public profile. The bundled mark and the current firm's note remain the fallback.
 */
const { tenant } = useTenantBranding();
const orgName = computed(() => tenant.value?.name ?? 'Associated Adjusters Sdn Bhd');
const orgNote = computed(() => tenant.value?.footer_note ?? 'Licensed Loss Adjusters & Investigators');
const orgLogo = computed(() => tenant.value?.logo_url ?? aasbLogo);
</script>

<template>
  <footer class="app-footer" aria-label="Workspace and builder">
    <div class="app-footer-inner" :class="{ 'is-narrow': narrow }">
      <div class="org">
        <img class="org-logo" :src="orgLogo" alt="" />
        <span class="org-copy">
          <span class="org-name">{{ orgName }}</span>
          <span v-if="orgNote" class="org-note">{{ orgNote }}</span>
        </span>
      </div>

      <div class="build">
        <span>Built by</span>
        <a
          class="build-link"
          href="https://www.merit.edu.my/tech"
          target="_blank"
          rel="noopener noreferrer"
          aria-label="Merit Techlab"
        >
          <img class="build-logo" :src="meritLogo" alt="" />
          <span>Techlab</span>
        </a>
      </div>
    </div>
  </footer>
</template>

<style scoped>
.app-footer {
  flex: 0 0 auto;
  margin-top: var(--space-24);
  border-top: 1px solid var(--color-hairline);
  background: var(--color-paper);
}

.app-footer-inner {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-12) var(--space-24);
  width: min(var(--page-max), 100% - 48px);
  margin-inline: auto;
  padding: 14px 0 16px;
}

.app-footer-inner.is-narrow {
  width: min(1080px, 100% - 64px);
}

.org {
  display: flex;
  align-items: center;
  gap: 9px;
  min-width: 0;
}

.org-logo {
  display: block;
  width: auto;
  height: 24px;
  opacity: 0.85;
}

.org-copy {
  display: flex;
  flex-direction: column;
  gap: 1px;
}

.org-name {
  color: var(--color-graphite);
  font-size: var(--text-date);
  font-weight: var(--weight-medium);
}

.org-note {
  color: var(--color-ash-gray);
  font-size: 11px;
}

.build {
  display: flex;
  align-items: center;
  gap: 5px;
  color: var(--color-ash-gray);
  font-size: 11px;
}

.build-link {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  color: var(--color-graphite);
  font-size: 11px;
  font-weight: var(--weight-medium);
  text-decoration: none;
}

.build-link:hover {
  color: var(--color-primary);
  text-decoration: underline;
  text-underline-offset: 2px;
}

.build-logo {
  display: block;
  width: auto;
  height: 22px;
}

@media (max-width: 720px) {
  .app-footer-inner,
  .app-footer-inner.is-narrow {
    width: calc(100% - 32px);
    align-items: flex-start;
  }
}
</style>
