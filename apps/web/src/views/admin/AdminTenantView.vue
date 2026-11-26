<script setup lang="ts">
import { useQuery, useQueryClient } from '@tanstack/vue-query';
import { computed, reactive, ref, watch } from 'vue';

import { getAdminTenant, updateAdminTenant } from '../../api/admin';
import aasbLogo from '../../assets/brand/aasb-logo.svg';
import AdminPageHeader from '../../components/AdminPageHeader.vue';
import AdminPanel from '../../components/AdminPanel.vue';
import { useAuthStore } from '../../stores/auth';

import type { TenantProfile, TenantProfileUpdate } from '@aasb/contracts';

const auth = useAuthStore();
const queryClient = useQueryClient();

const { data, isPending, isError, error, refetch } = useQuery({
  queryKey: ['admin', 'tenant'],
  queryFn: getAdminTenant,
});

const form = reactive({
  name: '',
  short_name: '',
  slug: '',
  footer_note: '',
  logo_url: '',
});

const saving = ref(false);
const banner = ref('');
const bannerTone = ref<'success' | 'error'>('success');

function initialise(tenant: TenantProfile): void {
  form.name = tenant.name;
  form.short_name = tenant.short_name;
  form.slug = tenant.slug;
  form.footer_note = tenant.footer_note ?? '';
  form.logo_url = tenant.logo_url ?? '';
}

watch(
  data,
  (tenant) => {
    if (tenant) initialise(tenant);
  },
  { immediate: true },
);

const previewLogo = computed(() => form.logo_url.trim() || aasbLogo);
const canSave = computed(
  () =>
    !saving.value && form.name.trim().length >= 2 && form.short_name.trim().length > 0 && form.slug.trim().length > 0,
);

function messageOf(value: unknown): string {
  return value instanceof Error ? value.message : 'Could not save the tenant profile.';
}

async function save(): Promise<void> {
  if (!canSave.value) return;

  saving.value = true;
  banner.value = '';

  const patch: TenantProfileUpdate = {
    name: form.name.trim(),
    short_name: form.short_name.trim(),
    slug: form.slug.trim().toLowerCase(),
    footer_note: form.footer_note.trim() || null,
    logo_url: form.logo_url.trim() || null,
  };

  try {
    const updated = await updateAdminTenant(patch);
    initialise(updated);

    // The footer reads the session tenant, so refresh it without waiting for the next sign-in.
    if (auth.user) auth.setUser({ ...auth.user, tenant: updated });

    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['admin', 'tenant'] }),
      queryClient.invalidateQueries({ queryKey: ['public', 'tenant'] }),
      queryClient.invalidateQueries({ queryKey: ['admin', 'audit'] }),
    ]);

    bannerTone.value = 'success';
    banner.value = 'Tenant profile saved and recorded in the audit log.';
  } catch (value) {
    bannerTone.value = 'error';
    banner.value = messageOf(value);
  } finally {
    saving.value = false;
  }
}
</script>

<template>
  <AdminPageHeader
    title="Tenant profile"
    lede="The firm that owns this workspace. These details drive the footer and the sign-in page; the product brand stays ADJors."
  />

  <div class="admin-stack">
    <div v-if="isError" class="admin-state is-error" role="alert">
      <p>{{ error instanceof Error ? error.message : 'Could not load the tenant profile.' }}</p>
      <div>
        <button class="btn btn-secondary btn-sm" type="button" @click="refetch()">Try again</button>
      </div>
    </div>

    <div v-else class="tenant-split">
      <AdminPanel
        title="Workspace identity"
        subtitle="Legal name and the short name used where space is tight."
        icon="building"
        tone="green"
      >
        <div v-if="isPending" class="admin-state">
          <span class="admin-skeleton" style="width: 55%"></span>
          <span class="admin-skeleton" style="width: 90%; margin-top: 10px"></span>
        </div>

        <form v-else class="tenant-form" @submit.prevent="save">
          <div class="tenant-grid">
            <label class="field is-wide">
              <span class="field-label">Legal name</span>
              <input v-model="form.name" class="input" type="text" maxlength="120" required />
              <span class="field-hint">Shown in the footer and on the sign-in page.</span>
            </label>

            <label class="field">
              <span class="field-label">Short name</span>
              <input v-model="form.short_name" class="input" type="text" maxlength="120" required />
              <span class="field-hint">Used in compact labels such as the workspace badge.</span>
            </label>

            <label class="field">
              <span class="field-label">Workspace slug</span>
              <input
                v-model="form.slug"
                class="input mono"
                type="text"
                maxlength="32"
                autocapitalize="none"
                spellcheck="false"
                required
              />
              <span class="field-hint">Lower-case letters, numbers or hyphens. Changing it changes sign-in links.</span>
            </label>

            <label class="field is-wide">
              <span class="field-label">Footer note</span>
              <input v-model="form.footer_note" class="input" type="text" maxlength="255" />
              <span class="field-hint">For example the licence line under the firm name. Leave blank to omit it.</span>
            </label>

            <label class="field is-wide">
              <span class="field-label">Logo URL</span>
              <input v-model="form.logo_url" class="input mono" type="url" maxlength="512" placeholder="https://…" />
              <span class="field-hint">Absolute https URL. The bundled AASB mark is used when this is empty.</span>
            </label>
          </div>

          <p v-if="banner" class="admin-banner" :class="`is-${bannerTone}`" role="status">{{ banner }}</p>
        </form>

        <template #footer>
          <button class="btn btn-primary" type="button" :disabled="!canSave || isPending || isError" @click="save">
            {{ saving ? 'Saving…' : 'Save profile' }}
          </button>
        </template>
      </AdminPanel>

      <AdminPanel
        title="Footer preview"
        subtitle="How the shared footer will render for this tenant."
        icon="monitor"
        tone="slate"
      >
        <div class="footer-preview">
          <div class="preview-org">
            <img class="preview-logo" :src="previewLogo" alt="" />
            <span class="preview-copy">
              <span class="preview-name">{{ form.name || 'Firm name' }}</span>
              <span v-if="form.footer_note.trim()" class="preview-note">{{ form.footer_note }}</span>
            </span>
          </div>
          <span class="preview-build">Built by Merit Techlab</span>
        </div>

        <dl class="admin-kv">
          <dt>Tenant code</dt>
          <dd class="mono">{{ data?.code ?? '—' }}</dd>
          <dt>Workspace</dt>
          <dd class="mono">{{ form.slug || '—' }}</dd>
          <dt>Sign-in link</dt>
          <dd class="mono">/?tenant={{ form.slug || '…' }}</dd>
        </dl>
      </AdminPanel>
    </div>
  </div>
</template>

<style scoped>
.tenant-split {
  display: grid;
  grid-template-columns: minmax(0, 1.25fr) minmax(0, 0.75fr);
  gap: var(--space-16);
  align-items: start;
}

.tenant-form {
  display: grid;
  gap: var(--space-12);
}

.tenant-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: var(--space-12);
}

.tenant-grid .is-wide {
  grid-column: 1 / -1;
}

.footer-preview {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-12);
  padding: 14px var(--space-12);
  border: 1px solid var(--color-hairline);
  border-radius: var(--radius-inner);
  background: var(--color-mist-panel);
}

.preview-org {
  display: flex;
  align-items: center;
  gap: 9px;
  min-width: 0;
}

.preview-logo {
  display: block;
  width: auto;
  height: 24px;
  opacity: 0.85;
}

.preview-copy {
  display: flex;
  flex-direction: column;
  gap: 1px;
}

.preview-name {
  color: var(--color-graphite);
  font-size: var(--text-date);
  font-weight: var(--weight-medium);
}

.preview-note,
.preview-build {
  color: var(--color-ash-gray);
  font-size: 11px;
}

@media (max-width: 1000px) {
  .tenant-split {
    grid-template-columns: minmax(0, 1fr);
  }
}

@media (max-width: 720px) {
  .tenant-grid {
    grid-template-columns: minmax(0, 1fr);
  }
}
</style>
