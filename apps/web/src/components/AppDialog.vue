<script setup lang="ts">
import { onBeforeUnmount, onMounted } from 'vue';

/**
 * The one dialog shell. Every action uses it so the header, body and footer never drift:
 *   tone     — the header wash: info, warning, success or danger
 *   subtitle — one quiet line under the title, for the rule or scope of the action
 *   wide     — the two-column Edit casefile form
 *
 * Teleported to `body` so a popover or an overflow context can never clip it; closes on Escape or a click on the
 * backdrop, but never on a click inside.
 */
const props = withDefaults(
  defineProps<{
    title: string;
    subtitle?: string;
    tone?: 'info' | 'warning' | 'success' | 'danger';
    wide?: boolean;
    xl?: boolean;
    /** Acknowledgement dialogs stay until their own button is used: no Escape, backdrop or close X. */
    dismissible?: boolean;
  }>(),
  {
    tone: 'info',
    wide: false,
    xl: false,
    dismissible: true,
  },
);

const emit = defineEmits<{ close: [] }>();

function onKey(event: KeyboardEvent): void {
  if (!props.dismissible) return;
  if (event.key === 'Escape') emit('close');
}

function close(): void {
  if (props.dismissible) emit('close');
}

onMounted(() => window.addEventListener('keydown', onKey));
onBeforeUnmount(() => window.removeEventListener('keydown', onKey));
</script>

<template>
  <Teleport to="body">
    <div class="overlay" @click.self="close">
      <div
        class="panel"
        :class="[`panel--${tone}`, { 'panel--wide': wide, 'panel--xl': xl }]"
        role="dialog"
        aria-modal="true"
        :aria-label="title"
      >
        <header class="head">
          <div class="head-copy">
            <div class="head-title">
              <span class="head-dot" aria-hidden="true"></span>
              <h2>{{ title }}</h2>
            </div>
            <p v-if="subtitle" class="head-sub">{{ subtitle }}</p>
          </div>
          <button v-if="dismissible" class="close" type="button" aria-label="Close" @click="close">×</button>
        </header>

        <div class="body">
          <slot />
        </div>

        <footer class="foot">
          <slot name="footer" />
        </footer>
      </div>
    </div>
  </Teleport>
</template>

<style scoped>
.overlay {
  position: fixed;
  z-index: 100;
  inset: 0;
  display: grid;
  place-items: center;
  padding: var(--space-24);
  background: rgba(13, 13, 13, 0.34);
  backdrop-filter: blur(3px);
}

.panel {
  display: flex;
  width: min(520px, 100%);
  max-height: 86vh;
  flex-direction: column;
  overflow: hidden;
  border: 1px solid var(--color-hairline);
  border-radius: var(--radius-card);
  background: var(--color-paper);
  box-shadow: var(--shadow-product-window);
}

.panel--wide {
  width: min(700px, 100%);
}

.panel--xl {
  width: min(980px, 100%);
}

.head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-12);
  padding: 14px 20px;
  border-bottom: 1px solid #d6e6f5;
  background: var(--color-info-wash);
}

.head-copy {
  display: grid;
  min-width: 0;
  gap: 2px;
  color: var(--color-primary);
}

.head-title {
  display: flex;
  align-items: center;
  gap: 9px;
  min-width: 0;
}

.head-sub {
  overflow: hidden;
  padding-left: 16px;
  color: currentColor;
  font-size: var(--text-date);
  line-height: 1.4;
  opacity: 0.76;
  text-overflow: ellipsis;
}

.head-dot {
  width: 7px;
  height: 7px;
  flex: 0 0 auto;
  border-radius: 50%;
  background: var(--color-primary);
}

.head h2 {
  color: var(--color-primary);
  font-size: var(--text-body);
  font-weight: var(--weight-medium);
  letter-spacing: 0;
}

.panel--warning .head {
  border-bottom-color: #f5dfb9;
  background: var(--color-warning-wash);
}

.panel--warning .head-copy {
  color: var(--color-warning-strong);
}

.panel--warning .head h2 {
  color: var(--color-warning-strong);
}

.panel--warning .head-dot {
  background: var(--color-warning);
}

.panel--success .head {
  border-bottom-color: #cce8d9;
  background: var(--color-success-wash);
}

.panel--success .head-copy {
  color: var(--color-success);
}

.panel--success .head h2 {
  color: var(--color-success);
}

.panel--success .head-dot {
  background: var(--color-success);
}

.panel--danger .head {
  border-bottom-color: #f2b8ae;
  background: var(--color-danger-wash);
}

.panel--danger .head-copy {
  color: var(--color-danger-strong);
}

.panel--danger .head h2 {
  color: var(--color-danger-strong);
}

.panel--danger .head-dot {
  background: var(--color-danger);
}

.close {
  width: 28px;
  height: 28px;
  flex: 0 0 auto;
  border: 0;
  border-radius: var(--radius-nav);
  background: none;
  color: var(--color-graphite);
  font-size: 18px;
  line-height: 1;
  cursor: pointer;
}

.close:hover {
  background: rgba(0, 0, 0, 0.06);
  color: var(--color-ink);
}

.body {
  display: grid;
  gap: 14px;
  overflow: auto;
  padding: 20px;
}

.foot {
  display: flex;
  justify-content: flex-end;
  gap: var(--space-8);
  padding: 12px 20px;
  border-top: 1px solid var(--color-hairline);
  background: var(--color-mist-panel);
}

.foot:empty {
  display: none;
}

@media (max-width: 560px) {
  .overlay {
    padding: var(--space-16);
  }

  .head {
    padding: 12px 16px;
  }

  .body {
    padding: 16px;
  }

  .foot {
    padding: 12px 16px;
  }
}
</style>
