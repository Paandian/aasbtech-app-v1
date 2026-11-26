<script setup lang="ts">
import { useQuery } from '@tanstack/vue-query';
import { computed } from 'vue';

import { getAdminRoles } from '../../api/admin';
import { ApiError } from '../../api/client';
import AdminPageHeader from '../../components/AdminPageHeader.vue';
import { useAuthStore } from '../../stores/auth';

const auth = useAuthStore();

const { data, isPending, isError, error, refetch } = useQuery({
  queryKey: ['admin', 'roles'],
  queryFn: getAdminRoles,
  enabled: computed(() => auth.hasPermission('admin.users')),
});

const roles = computed(() => data.value ?? []);

const errorMessage = computed(() => {
  const value = error.value;
  if (value instanceof ApiError && value.code === 'FORBIDDEN') {
    return 'Your role does not have access to user management.';
  }
  return value instanceof Error ? value.message : 'Could not load roles.';
});
</script>

<template>
  <AdminPageHeader
    title="Roles"
    lede="The seeded role bundles and the permissions each one grants. Roles are assigned on the user form; the bundles themselves are code, not an editable table."
  />

  <div class="admin-stack">
    <div v-if="isError" class="admin-state is-error" role="alert">
      <p>{{ errorMessage }}</p>
      <div>
        <button class="btn btn-secondary btn-sm" type="button" @click="refetch()">Try again</button>
      </div>
    </div>

    <section v-else-if="isPending" class="role-grid" aria-hidden="true">
      <article v-for="index in 4" :key="index" class="admin-panel role-card">
        <div class="admin-panel-body">
          <span class="admin-skeleton" style="width: 40%"></span>
          <span class="admin-skeleton" style="width: 80%; margin-top: 10px"></span>
        </div>
      </article>
    </section>

    <section v-else class="role-grid" aria-label="Role bundles">
      <article v-for="role in roles" :key="role.code" class="admin-panel role-card">
        <header class="admin-panel-head">
          <div>
            <h2>{{ role.name_en }}</h2>
            <p class="mono role-code">{{ role.code }}</p>
          </div>
          <span class="admin-chip">{{ role.permissions.length }} permissions</span>
        </header>
        <div class="admin-panel-body">
          <div class="perm-wrap">
            <span v-for="permission in role.permissions" :key="permission" class="admin-chip">{{ permission }}</span>
          </div>
        </div>
      </article>
    </section>

    <p class="form-note">
      Read-only. Changing a role bundle is a code and seed change, so every tenant receives the same permission
      contract. Assign roles to a person on the user form.
    </p>
  </div>
</template>

<style scoped>
.role-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: var(--space-12);
}

.role-card {
  align-self: start;
}

.role-code {
  margin-top: 1px;
  color: var(--color-ash-gray);
  font-size: 11px;
}

.perm-wrap {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
}

@media (max-width: 900px) {
  .role-grid {
    grid-template-columns: minmax(0, 1fr);
  }
}
</style>
