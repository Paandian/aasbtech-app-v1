<script setup lang="ts">
import brandCreditSvg from '../assets/brand/brand-credit.svg?raw';

/**
 * Approved Merit builder credit. Presentation only: no link, hover state, click handler or legal meaning. The inline
 * SVG lets the labels and wordmark follow the footer surface while the ember contour keeps its approved colour.
 */
withDefaults(defineProps<{ tone?: 'ink' | 'light' }>(), { tone: 'ink' });
</script>

<template>
  <span class="brand-credit" :class="`brand-credit--${tone}`" v-html="brandCreditSvg" />
</template>

<style scoped>
.brand-credit {
  display: inline-flex;
  align-items: center;
  flex: none;
  line-height: 0;
  vertical-align: middle;
}

.brand-credit--ink {
  color: var(--color-graphite);
  --brand-credit-wordmark: var(--color-ink);
}

.brand-credit--light {
  color: #fff;
  --brand-credit-wordmark: #fff;
}

.brand-credit :deep(svg) {
  display: block;
  width: auto;
  height: 18px;
  letter-spacing: normal;
  text-transform: none;
  word-spacing: normal;
}

@media (max-width: 640px) {
  .brand-credit :deep(svg) {
    height: 16px;
  }
}
</style>
