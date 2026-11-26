<script setup lang="ts">
import { ADMIN_ICON_PATHS, type AdminNavIconName } from '../lib/adminIcons';

defineProps<{ name: AdminNavIconName }>();
</script>

<template>
  <svg class="admin-nav-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
    <path v-for="path in ADMIN_ICON_PATHS[name]" :key="path" :d="path" />
  </svg>
</template>

<style scoped>
.admin-nav-icon {
  width: 16px;
  height: 16px;
  flex: 0 0 auto;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.7;
  stroke-linecap: round;
  stroke-linejoin: round;
}
</style>
