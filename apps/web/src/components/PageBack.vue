<script setup lang="ts">
import { computed } from 'vue';
import { useRoute, useRouter } from 'vue-router';

const route = useRoute();
const router = useRouter();

const hasHistory = computed(() => {
  const state = window.history.state as { back?: string | null } | null;
  return Boolean(state?.back);
});

/** Hide on the queue/welcome landing pages unless the user actually arrived from somewhere else. */
const visible = computed(() => (route.name !== 'welcome' && route.name !== 'casefiles') || hasHistory.value);

function goBack(): void {
  const state = window.history.state as { back?: string | null } | null;
  if (state?.back) router.back();
  else void router.push({ name: 'casefiles' });
}
</script>

<template>
  <div v-if="visible" class="page-back-row">
    <button class="btn btn-secondary page-back" type="button" @click="goBack">
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d="M15 5l-7 7 7 7" />
      </svg>
      Back
    </button>
  </div>
</template>

<style scoped>
.page-back-row {
  display: flex;
  justify-content: flex-end;
  margin-bottom: 6px;
}

.page-back {
  gap: 5px;
  height: 32px;
  padding: 0 11px;
  color: var(--color-graphite);
  font-size: var(--text-date);
}

.page-back:hover {
  color: var(--color-ink);
}

.page-back svg {
  width: 15px;
  height: 15px;
  fill: none;
  stroke: currentColor;
  stroke-linecap: round;
  stroke-linejoin: round;
  stroke-width: 1.8;
}

@media (max-width: 560px) {
  .page-back-row {
    justify-content: stretch;
  }

  .page-back {
    width: 100%;
    justify-content: center;
  }
}
</style>
