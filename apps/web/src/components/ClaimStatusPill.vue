<script setup lang="ts">
import { computed } from 'vue';

import { claimStatusLabel, claimStatusTone } from '../lib/claims';

import type { ClaimGroupStatus } from '@aasb/contracts';

const props = defineProps<{ status: ClaimGroupStatus }>();

const label = computed(() => claimStatusLabel(props.status));
const tone = computed(() => claimStatusTone(props.status));
</script>

<template>
  <span class="claim-pill" :class="`is-${tone}`">
    <span class="dot" aria-hidden="true" />
    {{ label }}
  </span>
</template>

<style scoped>
.claim-pill {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  max-width: 100%;
  height: 22px;
  padding: 0 9px;
  border-radius: var(--radius-pill);
  font-size: 11px;
  font-weight: var(--weight-medium);
  line-height: 1;
  white-space: nowrap;
}

.dot {
  width: 5px;
  height: 5px;
  flex: 0 0 auto;
  border-radius: 50%;
  background: currentColor;
}

.is-draft,
.is-pending {
  background: var(--color-chip-gray);
  color: var(--color-graphite);
}

.is-review {
  background: var(--color-warning-wash);
  color: var(--color-warning-strong);
}

.is-approved {
  background: var(--color-info-wash);
  color: var(--color-primary);
}

.is-attention {
  background: var(--color-danger-wash);
  color: var(--color-danger-strong);
}

.is-paid {
  background: var(--color-success-wash);
  color: var(--color-success);
}
</style>
