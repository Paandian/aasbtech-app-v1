<script setup lang="ts">
/**
 * The product wordmark. The product is ADJors; the firm (AASB) is credited in the footer, not here.
 * Kept as text so the brand has no logo asset to maintain.
 */
</script>

<template>
  <span class="product-brand">
    <span class="word">ADJ<span class="ors">ors</span></span>
    <span class="tagline">Adjusters Online Reporting System</span>
  </span>
</template>

<style scoped>
.product-brand {
  display: inline-flex;
  flex-direction: column;
  gap: 2px;
  line-height: 1;
}

.word {
  color: var(--color-ink);
  font-size: 20px;
  font-weight: 700;
  letter-spacing: -0.5px;
  line-height: 1;
}

.ors {
  color: var(--color-brand-green);
}

.tagline {
  color: var(--color-ash-gray);
  font-size: 8.5px;
  font-weight: var(--weight-medium);
  letter-spacing: 0.55px;
  line-height: 1.1;
  text-transform: uppercase;
  white-space: nowrap;
}

@media (max-width: 760px) {
  .tagline {
    display: none;
  }
}
</style>
