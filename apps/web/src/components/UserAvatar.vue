<script setup lang="ts">
import { useQuery } from '@tanstack/vue-query';
import { computed, onBeforeUnmount, ref, watch } from 'vue';

import { getAccountPhoto, getAccountProfile } from '../api/account';
import { useAuthStore } from '../stores/auth';

withDefaults(defineProps<{ size?: number }>(), { size: 28 });

const auth = useAuthStore();
const photoUrl = ref<string | null>(null);

const profileQuery = useQuery({
  queryKey: ['account', 'profile'],
  queryFn: getAccountProfile,
  enabled: computed(() => auth.isAuthenticated),
});

const photoKey = computed(() => profileQuery.data.value?.photo_key ?? null);
const photoQuery = useQuery({
  queryKey: computed(() => ['account', 'photo', photoKey.value]),
  queryFn: getAccountPhoto,
  enabled: computed(() => photoKey.value !== null),
  retry: false,
});

const displayName = computed(
  () => profileQuery.data.value?.full_name ?? auth.user?.full_name ?? auth.user?.username ?? 'User',
);

const initials = computed(() => {
  const source = profileQuery.data.value?.full_name ?? auth.user?.full_name ?? auth.user?.username ?? 'U';
  const parts = source.trim().split(/\s+/).filter(Boolean);
  if (parts.length > 1) return `${parts[0]?.[0] ?? ''}${parts[1]?.[0] ?? ''}`.toUpperCase();
  return source.slice(0, 2).toUpperCase();
});

watch(
  photoQuery.data,
  (blob) => {
    if (photoUrl.value) URL.revokeObjectURL(photoUrl.value);
    photoUrl.value = blob ? URL.createObjectURL(blob) : null;
  },
  { immediate: true },
);

onBeforeUnmount(() => {
  if (photoUrl.value) URL.revokeObjectURL(photoUrl.value);
});
</script>

<template>
  <span class="avatar" :style="{ width: `${size}px`, height: `${size}px` }" :aria-label="`${displayName} profile`">
    <img v-if="photoUrl" :src="photoUrl" :alt="`${displayName} profile photo`" />
    <span v-else class="avatar-initials" aria-hidden="true">{{ initials }}</span>
  </span>
</template>

<style scoped>
.avatar {
  display: inline-grid;
  flex: none;
  place-items: center;
  overflow: hidden;
  border: 1px solid var(--color-hairline);
  border-radius: 50%;
  background: var(--color-info-wash);
  color: var(--color-primary);
  font-size: 11px;
  font-weight: var(--weight-medium);
  line-height: 1;
}

.avatar img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.avatar-initials {
  letter-spacing: 0.2px;
}
</style>
