<script setup lang="ts">
import type { CasefileActivity } from '@aasb/contracts';

import { activityDetail, activityLabel } from '../lib/activity';
import { formatTimestamp } from '../lib/format';

withDefaults(defineProps<{ events: CasefileActivity[]; dense?: boolean }>(), { dense: false });
</script>

<template>
  <ol class="feed" :class="{ 'feed--dense': dense }">
    <li v-for="event in events" :key="event.id">
      <span class="feed-dot" :class="{ 'is-migrated': event.source === 'MIGRATION' }"></span>
      <span class="feed-copy">
        <span class="feed-line">
          <span class="feed-label">{{ activityLabel(event.event_code) }}</span>
          <span v-if="event.source === 'MIGRATION'" class="feed-tag">Migrated</span>
        </span>
        <span v-if="activityDetail(event)" class="feed-detail">{{ activityDetail(event) }}</span>
        <span class="feed-meta">{{ event.actor_name ?? 'System' }} · {{ formatTimestamp(event.occurred_at) }}</span>
      </span>
    </li>
  </ol>
</template>

<style scoped>
.feed {
  display: grid;
  gap: 12px;
  margin: 0;
  padding: 0;
  list-style: none;
}

.feed--dense {
  gap: 10px;
}

.feed li {
  display: grid;
  grid-template-columns: 8px minmax(0, 1fr);
  align-items: start;
  gap: 9px;
}

.feed-dot {
  width: 7px;
  height: 7px;
  margin-top: 6px;
  border-radius: 50%;
  background: var(--color-primary);
}

.feed-dot.is-migrated {
  background: var(--color-fog-gray);
}

.feed-copy {
  display: grid;
  gap: 1px;
  min-width: 0;
}

.feed-line {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
}

.feed-label {
  color: var(--color-ink);
  font-size: var(--text-date);
  font-weight: var(--weight-medium);
}

.feed-tag {
  padding: 1px 6px;
  border-radius: var(--radius-pill);
  background: var(--color-chip-gray);
  color: var(--color-ash-gray);
  font-size: 10px;
  letter-spacing: 0.3px;
  text-transform: uppercase;
}

.feed-detail {
  color: var(--color-graphite);
  font-size: 11px;
  overflow-wrap: anywhere;
}

.feed-meta {
  color: var(--color-ash-gray);
  font-size: 11px;
}
</style>
