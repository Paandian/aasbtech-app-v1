<script setup lang="ts">
import { computed } from 'vue';

import { stageLabel, stageShortLabel } from '../lib/format';

const props = withDefaults(defineProps<{ code: string | null; short?: boolean }>(), { short: false });

const label = computed(() => (props.short ? stageShortLabel(props.code) : stageLabel(props.code)));

/** One tone per workflow step, so the queue and the detail read the same at a glance. */
const tone = computed(() => {
  switch (props.code) {
    case 'NEW':
    case 'PEND':
    case 'BRAC':
      return 'new';
    case 'ADAC':
    case 'INVE':
      return 'investigation';
    case 'PEDI':
    case 'EDAC':
    case 'EDI':
      return 'editing';
    case 'PAPP':
      return 'approval';
    case 'HOLD':
      return 'hold';
    case 'PFORM':
    case 'CLERK':
    case 'FOIN':
      return 'formatting';
    case 'INFI':
      return 'invoicing';
    case 'DISP':
    case 'PDISP':
      return 'dispatch';
    case 'CLO':
      return 'closed';
    case 'CANC':
      return 'cancel';
    default:
      return 'cancel';
  }
});
</script>

<template>
  <span class="stage-pill" :class="`is-${tone}`"> <span class="dot" aria-hidden="true"></span>{{ label }} </span>
</template>

<style scoped>
.stage-pill {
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

.is-new {
  background: var(--color-chip-gray);
  color: var(--color-graphite);
}

.is-investigation,
.is-formatting,
.is-dispatch {
  background: var(--color-info-wash);
  color: var(--color-primary);
}

.is-editing {
  background: #f6f3fc;
  color: #6b4fa3;
}

.is-approval,
.is-hold {
  background: var(--color-warning-wash);
  color: var(--color-warning-strong);
}

.is-invoicing,
.is-closed {
  background: var(--color-success-wash);
  color: var(--color-success);
}

.is-cancel {
  background: var(--color-chip-gray);
  color: var(--color-graphite);
}
</style>
