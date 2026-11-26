<script setup lang="ts">
import AdminPageHeader from '../../components/AdminPageHeader.vue';
import AdminSettingsGroup from '../../components/AdminSettingsGroup.vue';
</script>

<template>
  <AdminPageHeader
    title="Claim settings"
    lede="Review windows for the monthly claim workflow. These values are stored now and consumed by the claims slice (P5-08)."
  />

  <div class="admin-stack">
    <AdminSettingsGroup
      group="claims"
      title="Review windows"
      subtitle="Defaults mirror the V3 schedule: adjusters were locked on day 6, manager approval ran on day 9 and payroll approval on day 13."
      icon="receipt"
      tone="violet"
    />
  </div>
</template>
