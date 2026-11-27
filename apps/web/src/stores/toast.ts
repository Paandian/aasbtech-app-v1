import { defineStore } from 'pinia';
import { ref } from 'vue';

import type { RouteLocationRaw } from 'vue-router';

export type ToastTone = 'success' | 'info' | 'error';

export type ToastAction = { label: string; to: RouteLocationRaw };

export type Toast = {
  id: number;
  message: string;
  tone: ToastTone;
  action?: ToastAction;
};

/**
 * Transient action feedback. Form validation stays inline; this is for "it happened" messages that should survive a
 * route change (create a casefile, save a document, deactivate a user).
 */
export const useToastStore = defineStore('toast', () => {
  const toasts = ref<Toast[]>([]);
  const timers = new Map<number, ReturnType<typeof setTimeout>>();
  let nextId = 1;

  function dismiss(id: number): void {
    const timer = timers.get(id);
    if (timer) clearTimeout(timer);
    timers.delete(id);
    toasts.value = toasts.value.filter((toast) => toast.id !== id);
  }

  function push(message: string, tone: ToastTone = 'success', action?: ToastAction, ttl = 8000): number {
    const id = nextId++;
    toasts.value = [...toasts.value.slice(-2), { id, message, tone, ...(action ? { action } : {}) }];
    timers.set(
      id,
      setTimeout(() => dismiss(id), ttl),
    );
    return id;
  }

  return { toasts, push, dismiss };
});
