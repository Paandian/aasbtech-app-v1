<script setup lang="ts">
import { useQuery } from '@tanstack/vue-query';
import { computed } from 'vue';

import { getWorkspaceBulletins } from '../api/bulletins';
import { useAuthStore } from '../stores/auth';

/**
 * Active tenant notices for the signed-in shell. The API applies the role/branch audience; the page shows the first
 * three so a long notice never pushes the working queue out of view. The same feed is not the notification bell.
 */
const auth = useAuthStore();

const { data } = useQuery({
  queryKey: computed(() => ['bulletins', 'workspace', auth.user?.id ?? 0]),
  queryFn: getWorkspaceBulletins,
  enabled: computed(() => auth.user !== null),
  staleTime: 60_000,
  refetchInterval: 5 * 60_000,
  retry: false,
});

const items = computed(() => (data.value ?? []).slice(0, 3));
</script>

<template>
  <section v-if="items.length" class="workspace-bulletins" aria-label="Workspace notices">
    <article v-for="item in items" :key="item.id" class="notice" :class="`is-${item.severity}`">
      <span class="notice-severity">{{ item.severity }}</span>
      <div class="notice-copy">
        <h2>{{ item.title }}</h2>
        <p>{{ item.body }}</p>
      </div>
    </article>
  </section>
</template>

<style scoped>
.workspace-bulletins {
  display: grid;
  gap: 1px;
  width: min(var(--page-max), 100% - 48px);
  margin: var(--space-16) auto 0;
  overflow: hidden;
  border: 1px solid var(--color-hairline);
  border-radius: var(--radius-card);
  background: var(--color-hairline);
}

.notice {
  display: flex;
  align-items: flex-start;
  gap: var(--space-12);
  padding: 9px var(--space-16);
  border-left: 3px solid var(--color-primary);
  background: var(--color-paper);
}

.notice.is-warning {
  border-left-color: var(--color-warning);
}

.notice.is-critical {
  border-left-color: var(--color-danger);
}

.notice-severity {
  flex: 0 0 auto;
  padding-top: 2px;
  color: var(--color-primary);
  font-size: 9px;
  font-weight: var(--weight-medium);
  letter-spacing: 0.5px;
  text-transform: uppercase;
}

.notice.is-warning .notice-severity {
  color: var(--color-warning-strong);
}

.notice.is-critical .notice-severity {
  color: var(--color-danger);
}

.notice-copy {
  display: grid;
  min-width: 0;
  gap: 1px;
}

.notice-copy h2 {
  color: var(--color-ink);
  font-size: var(--text-date);
  font-weight: var(--weight-medium);
}

.notice-copy p {
  color: var(--color-graphite);
  font-size: var(--text-date);
  line-height: 1.5;
  white-space: pre-line;
}

@media (max-width: 640px) {
  .workspace-bulletins {
    width: calc(100% - 32px);
  }
}
</style>
