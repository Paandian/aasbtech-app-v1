import { onBeforeUnmount, onMounted } from 'vue';

import type { Ref } from 'vue';

/**
 * A `<details>` menu is a disclosure, not a permanent panel. Close it when the user presses Escape or points anywhere
 * outside it, and return focus to the summary on Escape. Multi-select popovers (the stage filter) stay open while the
 * user checks several options; they close on the same outside/Escape rule.
 *
 * Use this for menus only. Collapsible cards are also `<details>`, but they represent content state and must stay as
 * the user left them.
 */
export function useDismissableDetails(target: Ref<HTMLDetailsElement | null>): void {
  function close(): void {
    const element = target.value;
    if (!element?.open) return;
    element.open = false;
  }

  function onPointerDown(event: PointerEvent): void {
    const element = target.value;
    if (!element?.open) return;
    if (event.target instanceof Node && element.contains(event.target)) return;
    close();
  }

  function onKeydown(event: KeyboardEvent): void {
    if (event.key !== 'Escape') return;
    const element = target.value;
    if (!element?.open) return;
    close();
    element.querySelector('summary')?.focus();
  }

  onMounted(() => {
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeydown);
  });

  onBeforeUnmount(() => {
    document.removeEventListener('pointerdown', onPointerDown);
    document.removeEventListener('keydown', onKeydown);
  });
}
