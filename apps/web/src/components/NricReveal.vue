<script setup lang="ts">
import { computed, ref } from 'vue';

import { ApiError } from '../api/client';
import { revealCasefileNric } from '../api/casefiles';
import { useAuthStore } from '../stores/auth';
import { useToastStore } from '../stores/toast';

import type { CasefileNricField } from '@aasb/contracts';

/**
 * NRIC is sealed at rest. The control only appears for callers with `casefile.nric.read`; the API re-checks the
 * permission and the file's row scope, decrypts one field and writes an audit event. The revealed value lives in this
 * component's memory until the user hides it or leaves the page.
 */
const props = defineProps<{
  casefileId: number;
  field: CasefileNricField;
  onFile: boolean;
  /** Human field name for the toast, e.g. "Insured" or "Third party". */
  label: string;
}>();

const auth = useAuthStore();
const toast = useToastStore();
const value = ref<string | null | undefined>(undefined);
const loading = ref(false);

const canReveal = computed(() => auth.hasPermission('casefile.nric.read'));

async function reveal(): Promise<void> {
  loading.value = true;
  try {
    const result = await revealCasefileNric(props.casefileId, props.field);
    value.value = result.value;
    if (result.value === null) {
      toast.push(`No ${props.label.toLowerCase()} NRIC is on file.`, 'info');
    } else {
      toast.push('NRIC revealed. This access is recorded in the activity log.', 'success');
    }
  } catch (caught) {
    toast.push(
      caught instanceof ApiError || caught instanceof Error ? caught.message : 'Could not reveal the NRIC.',
      'error',
    );
  } finally {
    loading.value = false;
  }
}

function hide(): void {
  value.value = undefined;
}
</script>

<template>
  <span v-if="!onFile" class="nric-hint">Not on file</span>
  <template v-else-if="canReveal">
    <template v-if="value !== undefined">
      <span class="nric-value">{{ value ?? 'Not on file' }}</span>
      <button v-if="value !== null" type="button" class="nric-link" @click="hide">Hide</button>
    </template>
    <button
      v-else
      type="button"
      class="nric-link"
      :disabled="loading"
      :aria-label="`Reveal ${label} NRIC`"
      @click="reveal"
    >
      {{ loading ? 'Revealing…' : 'Reveal' }}
    </button>
  </template>
  <span v-else class="nric-hint">On file</span>
</template>

<style scoped>
.nric-hint {
  color: var(--color-ash-gray);
}

.nric-value {
  font-family: var(--font-mono);
  letter-spacing: 0.03em;
}

.nric-link {
  padding: 0;
  border: 0;
  background: none;
  color: var(--color-primary);
  font: inherit;
  font-weight: 600;
  text-decoration: underline;
  text-underline-offset: 2px;
  cursor: pointer;
}

.nric-value + .nric-link {
  margin-left: 0.5rem;
}

.nric-link:disabled {
  cursor: progress;
  opacity: 0.7;
}
</style>
