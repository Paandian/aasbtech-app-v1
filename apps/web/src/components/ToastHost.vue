<script setup lang="ts">
import { RouterLink } from 'vue-router';

import { useToastStore } from '../stores/toast';

const toast = useToastStore();
</script>

<template>
  <Teleport to="body">
    <div class="toast-stack" aria-live="polite" aria-atomic="false">
      <div
        v-for="item in toast.toasts"
        :key="item.id"
        class="toast"
        :class="`is-${item.tone}`"
        :role="item.tone === 'error' ? 'alert' : 'status'"
      >
        <span class="toast-dot" aria-hidden="true"></span>
        <span class="toast-message">{{ item.message }}</span>
        <RouterLink v-if="item.action" class="toast-action" :to="item.action.to" @click="toast.dismiss(item.id)">
          {{ item.action.label }}
        </RouterLink>
        <button class="toast-close" type="button" aria-label="Dismiss message" @click="toast.dismiss(item.id)">
          ×
        </button>
      </div>
    </div>
  </Teleport>
</template>

<style scoped>
.toast-stack {
  position: fixed;
  z-index: 200;
  right: 24px;
  bottom: 24px;
  display: grid;
  width: min(420px, calc(100vw - 32px));
  gap: 8px;
  pointer-events: none;
}

.toast {
  display: flex;
  align-items: flex-start;
  gap: 10px;
  padding: 12px 12px 12px 14px;
  border: 1px solid var(--color-hairline);
  border-left: 3px solid var(--color-primary);
  border-radius: var(--radius-card);
  background: var(--color-paper);
  box-shadow: var(--shadow-product-window);
  color: var(--color-ink);
  font-size: var(--text-ui);
  line-height: 1.45;
  pointer-events: auto;
  animation: toast-in 160ms var(--ease-out);
}

.toast.is-success {
  border-left-color: var(--color-success);
}

.toast.is-error {
  border-left-color: var(--color-danger);
}

.toast-dot {
  width: 7px;
  height: 7px;
  flex: 0 0 auto;
  margin-top: 5px;
  border-radius: 50%;
  background: var(--color-primary);
}

.toast.is-success .toast-dot {
  background: var(--color-success);
}

.toast.is-error .toast-dot {
  background: var(--color-danger);
}

.toast-message {
  flex: 1;
  min-width: 0;
}

.toast-action {
  flex: 0 0 auto;
  color: var(--color-primary);
  font-size: var(--text-date);
  font-weight: var(--weight-medium);
  text-decoration: none;
  white-space: nowrap;
}

.toast-action:hover {
  text-decoration: underline;
}

.toast-close {
  display: grid;
  width: 20px;
  height: 20px;
  flex: 0 0 auto;
  place-items: center;
  border: 0;
  border-radius: 50%;
  background: none;
  color: var(--color-ash-gray);
  font-size: 15px;
  line-height: 1;
  cursor: pointer;
}

.toast-close:hover {
  background: var(--color-chip-gray);
  color: var(--color-ink);
}

@keyframes toast-in {
  from {
    opacity: 0;
    transform: translateY(4px);
  }
  to {
    opacity: 1;
    transform: translateY(0);
  }
}

@media (max-width: 560px) {
  .toast-stack {
    right: 16px;
    bottom: 16px;
  }
}
</style>
