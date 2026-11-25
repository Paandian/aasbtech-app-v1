<script setup lang="ts">
import { onBeforeUnmount, onMounted } from 'vue';

/**
 * The one dialog shell. Teleported to `body` so a popover or an overflow context can never clip it; closes on Escape or
 * a click on the backdrop, but never on a click inside.
 */
defineProps<{ title: string }>();
const emit = defineEmits<{ close: [] }>();

function onKey(event: KeyboardEvent): void {
  if (event.key === 'Escape') emit('close');
}

onMounted(() => window.addEventListener('keydown', onKey));
onBeforeUnmount(() => window.removeEventListener('keydown', onKey));
</script>

<template>
  <Teleport to="body">
    <div class="overlay" @click.self="emit('close')">
      <div class="panel" role="dialog" aria-modal="true" :aria-label="title">
        <header class="head">
          <h2>{{ title }}</h2>
          <button class="close" type="button" aria-label="Close" @click="emit('close')">×</button>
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
  background: rgba(13, 13, 13, 0.28);
  backdrop-filter: blur(2px);
}

.panel {
  width: min(460px, 100%);
  max-height: 86vh;
  overflow: auto;
  border-radius: var(--radius-card);
  background: var(--color-paper);
  box-shadow: var(--shadow-product-window);
}

.head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-12);
  padding: var(--space-16) var(--space-24);
  border-bottom: 1px solid var(--color-hairline);
}

.head h2 {
  font-size: var(--text-body);
  font-weight: var(--weight-medium);
  letter-spacing: 0;
}

.close {
  width: 28px;
  height: 28px;
  border: 0;
  border-radius: var(--radius-nav);
  background: none;
  color: var(--color-graphite);
  font-size: 18px;
  line-height: 1;
  cursor: pointer;
}

.close:hover {
  background: var(--color-mist-panel);
  color: var(--color-ink);
}

.body {
  display: grid;
  gap: var(--space-12);
  padding: var(--space-16) var(--space-24) var(--space-24);
}

.foot {
  display: flex;
  justify-content: flex-end;
  gap: var(--space-8);
  padding: var(--space-12) var(--space-24);
  border-top: 1px solid var(--color-hairline);
}

.foot:empty {
  display: none;
}
</style>
