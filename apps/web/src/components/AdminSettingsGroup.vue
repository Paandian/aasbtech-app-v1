<script setup lang="ts">
import { useQuery, useQueryClient } from '@tanstack/vue-query';
import { computed, reactive, ref, watch } from 'vue';

import { getAdminSettings, updateAdminSettings } from '../api/admin';
import AdminPanel from './AdminPanel.vue';

import type { AdminNavIconName } from '../lib/adminIcons';
import type { AdminTone } from '../lib/adminUi';
import type { AdminSetting, AdminSettingsUpdate } from '@aasb/contracts';

const props = withDefaults(
  defineProps<{
    group: 'maintenance' | 'email' | 'claims' | 'notifications';
    title: string;
    subtitle: string;
    icon?: AdminNavIconName;
    tone?: AdminTone;
  }>(),
  { tone: 'slate', icon: 'settings' },
);

const queryClient = useQueryClient();
const { data, isPending, isError, error, refetch } = useQuery({
  queryKey: ['admin', 'settings'],
  queryFn: getAdminSettings,
});

const group = computed(() => data.value?.groups.find((entry) => entry.code === props.group) ?? null);
const form = reactive<Record<string, string | boolean>>({});
const saving = ref(false);
const banner = ref('');
const bannerTone = ref<'success' | 'error'>('success');

function toLocalInput(value: unknown): string {
  if (typeof value !== 'string' || value.length === 0) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60_000);
  return local.toISOString().slice(0, 16);
}

function initialise(settings: AdminSetting[]): void {
  for (const setting of settings) {
    if (setting.type === 'boolean') form[setting.key] = setting.value === true;
    else if (setting.type === 'datetime') form[setting.key] = toLocalInput(setting.value);
    else form[setting.key] = setting.value === null || setting.value === undefined ? '' : String(setting.value);
  }
}

watch(
  group,
  (value) => {
    if (value) initialise(value.settings);
  },
  { immediate: true },
);

const fields = computed(() => group.value?.settings ?? []);

function patchFor(settings: AdminSetting[]): AdminSettingsUpdate {
  const patch: Record<string, unknown> = {};
  for (const setting of settings) {
    const value = form[setting.key];
    if (setting.type === 'boolean') patch[setting.key] = value === true;
    else if (setting.type === 'number') patch[setting.key] = Number(value);
    else if (setting.type === 'datetime') {
      const text = String(value ?? '');
      patch[setting.key] = text.length === 0 ? null : new Date(text).toISOString();
    } else patch[setting.key] = String(value ?? '').trim();
  }
  return patch as AdminSettingsUpdate;
}

function messageOf(value: unknown): string {
  return value instanceof Error ? value.message : 'Could not save the settings.';
}

async function save(): Promise<void> {
  const settings = fields.value;
  if (settings.length === 0) return;
  saving.value = true;
  banner.value = '';
  try {
    await updateAdminSettings(patchFor(settings));
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['admin', 'settings'] }),
      queryClient.invalidateQueries({ queryKey: ['public', 'maintenance'] }),
      queryClient.invalidateQueries({ queryKey: ['admin', 'email'] }),
      queryClient.invalidateQueries({ queryKey: ['admin', 'audit'] }),
    ]);
    bannerTone.value = 'success';
    banner.value = 'Settings saved and recorded in the audit log.';
  } catch (value) {
    bannerTone.value = 'error';
    banner.value = messageOf(value);
  } finally {
    saving.value = false;
  }
}
</script>

<template>
  <AdminPanel :title="title" :subtitle="subtitle" :icon="icon" :tone="tone">
    <div v-if="isPending" class="admin-state">
      <span class="admin-skeleton" style="width: 55%"></span>
      <span class="admin-skeleton" style="width: 90%; margin-top: 10px"></span>
    </div>

    <div v-else-if="isError" class="admin-state is-error" role="alert">
      <p>{{ error instanceof Error ? error.message : 'Could not load the settings.' }}</p>
      <div>
        <button class="btn btn-secondary btn-sm" type="button" @click="refetch()">Try again</button>
      </div>
    </div>

    <form v-else class="settings-form" @submit.prevent="save">
      <div v-if="group" class="settings-grid">
        <label
          v-for="setting in group.settings"
          :key="setting.key"
          class="field"
          :class="{ 'is-wide': setting.type === 'string' || setting.type === 'boolean' }"
        >
          <template v-if="setting.type === 'boolean'">
            <span class="settings-toggle">
              <input v-model="form[setting.key]" type="checkbox" />
              <span class="settings-toggle-copy">
                <span class="field-label">{{ setting.label }}</span>
                <span v-if="setting.hint" class="field-hint">{{ setting.hint }}</span>
              </span>
            </span>
          </template>

          <template v-else>
            <span class="field-label">{{ setting.label }}</span>
            <input
              v-if="setting.type === 'datetime'"
              v-model="form[setting.key]"
              class="input"
              type="datetime-local"
              :aria-label="setting.label"
            />
            <input
              v-else-if="setting.type === 'number'"
              v-model="form[setting.key]"
              class="input"
              type="number"
              :min="setting.min ?? undefined"
              :max="setting.max ?? undefined"
              :aria-label="setting.label"
            />
            <input
              v-else
              v-model="form[setting.key]"
              class="input"
              :type="setting.type === 'email' ? 'email' : 'text'"
              :aria-label="setting.label"
            />
            <span v-if="setting.hint" class="field-hint">{{ setting.hint }}</span>
          </template>
        </label>
      </div>

      <p v-if="banner" class="admin-banner" :class="`is-${bannerTone}`" role="status">{{ banner }}</p>
    </form>

    <template #footer>
      <button class="btn btn-primary" type="button" :disabled="saving || isPending || isError" @click="save">
        {{ saving ? 'Saving…' : 'Save changes' }}
      </button>
    </template>
  </AdminPanel>
</template>

<style scoped>
.settings-form {
  display: grid;
  gap: var(--space-12);
}

.settings-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: var(--space-12);
}

.settings-grid .is-wide {
  grid-column: 1 / -1;
}

.settings-toggle {
  display: flex;
  align-items: flex-start;
  gap: var(--space-10);
  padding: var(--space-10) var(--space-12);
  border: 1px solid var(--color-hairline);
  border-radius: var(--radius-inner);
  background: var(--color-mist-panel);
  cursor: pointer;
}

.settings-toggle input {
  margin-top: 3px;
  accent-color: var(--color-primary);
}

.settings-toggle-copy {
  display: grid;
  gap: 2px;
}

@media (max-width: 720px) {
  .settings-grid {
    grid-template-columns: minmax(0, 1fr);
  }
}
</style>
