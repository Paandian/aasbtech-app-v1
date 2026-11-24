<script setup lang="ts">
withDefaults(defineProps<{ compact?: boolean }>(), { compact: false });
</script>

<template>
  <span class="brand" :class="{ 'brand--compact': compact }">
    <span class="mark" aria-hidden="true"> <i></i><i></i><i></i><i></i> </span>
    <span class="text">
      <span class="name">AASB</span>
      <span v-if="!compact" class="sub">Online Reporting</span>
    </span>
  </span>
</template>

<style scoped>
.brand {
  display: inline-flex;
  align-items: center;
  gap: 10px;
}

.mark {
  display: grid;
  grid-template-columns: repeat(2, 1fr);
  gap: 2px;
  width: 26px;
  height: 26px;
  padding: 5px;
  border-radius: 7px;
  background: var(--color-carbon-black);
}

.mark i {
  background: var(--color-paper);
}

.mark i:nth-child(2),
.mark i:nth-child(3) {
  background: var(--color-ash-gray);
}

.text {
  display: grid;
  line-height: 1;
}

.name {
  font-size: 15px;
  font-weight: var(--weight-medium);
  letter-spacing: -0.24px;
}

.sub {
  margin-top: 3px;
  color: var(--color-ash-gray);
  font-size: var(--text-label);
  font-weight: var(--weight-medium);
  letter-spacing: 0.5px;
  line-height: 1;
  text-transform: uppercase;
}
</style>
