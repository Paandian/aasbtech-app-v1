<script setup lang="ts">
import type { AdminNavIconName } from '../lib/adminIcons';
import type { AdminTone } from '../lib/adminUi';

import AdminNavIcon from './AdminNavIcon.vue';

/**
 * The one admin card shell. It mirrors `AppDialog`: a tinted header carrying an icon tile, title and an optional
 * badge/actions row, a paper body and an optional mist footer. Keeping panels on the dialog rhythm is what makes the
 * dashboard feel like the rest of the product instead of a second visual language.
 */
withDefaults(
  defineProps<{
    title?: string;
    subtitle?: string;
    icon?: AdminNavIconName;
    tone?: AdminTone;
    flush?: boolean;
  }>(),
  { tone: 'blue', flush: false },
);
</script>

<template>
  <section class="admin-panel" :class="`tone-${tone}`">
    <header v-if="title || $slots['badge'] || $slots['actions']" class="admin-panel-head">
      <div class="admin-panel-heading">
        <span v-if="icon" class="admin-panel-icon">
          <AdminNavIcon :name="icon" />
        </span>
        <div class="admin-panel-titles">
          <h2 v-if="title">{{ title }}</h2>
          <p v-if="subtitle" class="admin-panel-sub">{{ subtitle }}</p>
        </div>
        <slot name="badge" />
      </div>

      <div v-if="$slots['actions']" class="admin-panel-actions">
        <slot name="actions" />
      </div>
    </header>

    <div class="admin-panel-body" :class="{ 'is-flush': flush }">
      <slot />
    </div>

    <footer v-if="$slots['footer']" class="admin-panel-foot">
      <slot name="footer" />
    </footer>
  </section>
</template>

<style scoped>
.admin-panel {
  --panel-tone: var(--tone, var(--color-primary));
  --panel-ink: var(--tone-ink, var(--color-primary));
  --panel-wash: var(--tone-wash, var(--color-info-wash));
  --panel-border: var(--tone-border, #d6e6f5);

  display: flex;
  min-width: 0;
  flex-direction: column;
  overflow: hidden;
  border: 1px solid var(--color-hairline);
  border-radius: var(--radius-card);
  background: var(--color-paper);
}

.admin-panel-head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-12);
  padding: 11px 16px;
  border-bottom: 1px solid var(--panel-border);
  background: var(--panel-wash);
}

.admin-panel-heading {
  display: flex;
  min-width: 0;
  align-items: center;
  gap: var(--space-10);
}

.admin-panel-icon {
  display: grid;
  width: 26px;
  height: 26px;
  flex: 0 0 auto;
  place-items: center;
  border-radius: 7px;
  background: var(--color-paper);
  box-shadow: inset 0 0 0 1px var(--panel-border);
  color: var(--panel-tone);
}

.admin-panel-titles {
  display: grid;
  min-width: 0;
  gap: 1px;
}

.admin-panel-head h2 {
  overflow: hidden;
  color: var(--panel-ink);
  font-size: var(--text-card-title);
  font-weight: var(--weight-medium);
  letter-spacing: -0.1px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.admin-panel-sub {
  overflow: hidden;
  color: var(--color-graphite);
  font-size: var(--text-date);
  line-height: 1.4;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.admin-panel-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-8);
  margin-left: auto;
}

.admin-panel-body {
  flex: 1;
  min-width: 0;
  padding: var(--space-16);
}

.admin-panel-body.is-flush {
  padding: 0;
}

.admin-panel-foot {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-8);
  padding: 9px 16px;
  border-top: 1px solid var(--color-hairline);
  background: var(--color-mist-panel);
}

.admin-panel-foot:empty {
  display: none;
}

@media (max-width: 640px) {
  .admin-panel-head {
    padding: 10px 12px;
  }

  .admin-panel-sub {
    overflow: visible;
    white-space: normal;
  }

  .admin-panel-body {
    padding: var(--space-12);
  }
}
</style>
