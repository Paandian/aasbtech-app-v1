<script setup lang="ts">
import { computed } from 'vue';

import { useAuthStore } from '../stores/auth';

defineProps<{ title: string; lede?: string; showArea?: boolean }>();

const auth = useAuthStore();
const isSuper = computed(() => auth.user?.roles.includes('super_admin') ?? false);
</script>

<template>
  <header class="admin-head">
    <div class="admin-head-main">
      <div v-if="showArea !== false" class="admin-kicker">
        <span class="pill pill-info">Administration</span>
        <span v-if="isSuper" class="pill pill-super">Super admin</span>
      </div>
      <h1>{{ title }}</h1>
      <p v-if="lede" class="lede">{{ lede }}</p>
    </div>
    <div v-if="$slots['actions']" class="admin-head-actions">
      <slot name="actions" />
    </div>
  </header>
</template>

<style scoped>
.admin-head {
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  gap: var(--space-24);
  margin-bottom: var(--space-24);
}

.admin-head-main {
  min-width: 0;
}

.admin-kicker {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-8);
}

.pill {
  display: inline-flex;
  align-items: center;
  height: 22px;
  padding: 0 9px;
  border-radius: var(--radius-pill);
  font-size: 11px;
  font-weight: var(--weight-medium);
  white-space: nowrap;
}

.pill-info {
  background: var(--color-info-wash);
  color: var(--color-primary);
}

.pill-super {
  border: 1px solid #f0d9ae;
  background: var(--color-warning-wash);
  color: var(--color-warning-strong);
}

h1 {
  margin-top: var(--space-6);
  font-size: var(--text-heading);
}

.lede {
  max-width: 72ch;
  margin-top: var(--space-6);
  color: var(--color-graphite);
  font-size: var(--text-ui);
}

.admin-head-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-8);
}

@media (max-width: 720px) {
  .admin-head {
    flex-direction: column;
    align-items: flex-start;
  }
}
</style>
