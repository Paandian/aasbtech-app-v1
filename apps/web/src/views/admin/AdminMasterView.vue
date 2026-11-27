<script setup lang="ts">
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/vue-query';
import { computed, reactive, ref, watch } from 'vue';
import { useRoute } from 'vue-router';

import {
  createAdminMaster,
  getAdminMaster,
  getAdminMasterReference,
  listAdminMaster,
  updateAdminMaster,
} from '../../api/admin';
import { ApiError } from '../../api/client';
import AdminPageHeader from '../../components/AdminPageHeader.vue';
import AdminPanel from '../../components/AdminPanel.vue';
import AppDialog from '../../components/AppDialog.vue';
import { MASTER_CONFIGS, masterFields, type MasterField, type MasterOptionSource } from '../../lib/adminMaster';
import { formatQuantity, formatTimestamp } from '../../lib/format';

import type {
  AdminMasterDetail,
  AdminMasterEntity,
  AdminMasterListQuery,
  AdminMasterRow,
  AdminMasterUsage,
} from '@aasb/contracts';

const route = useRoute();
const queryClient = useQueryClient();

const entity = computed<AdminMasterEntity>(
  () => (route.meta.masterEntity as AdminMasterEntity | undefined) ?? 'branch',
);
const config = computed(() => MASTER_CONFIGS[entity.value]);

/* Filters ------------------------------------------------------------------------------------------------------ */

const searchInput = ref('');
const search = ref('');
const statusFilter = ref<'all' | 'true' | 'false'>('all');
const parentFilter = ref('');
const page = ref(1);
const pageSize = ref(25);
const sort = ref(config.value.defaultSort);

let debounce: ReturnType<typeof setTimeout> | undefined;
watch(searchInput, (value) => {
  clearTimeout(debounce);
  debounce = setTimeout(() => {
    search.value = value.trim();
    page.value = 1;
  }, 250);
});

watch([statusFilter, parentFilter], () => {
  page.value = 1;
});

watch(pageSize, () => {
  page.value = 1;
});

watch(sort, () => {
  page.value = 1;
});

/** Keep a destination link honest: switching entity resets the filters, the pager and any open dialog. */
watch(entity, (next) => {
  clearTimeout(debounce);
  searchInput.value = '';
  search.value = '';
  statusFilter.value = 'all';
  parentFilter.value = '';
  page.value = 1;
  sort.value = MASTER_CONFIGS[next].defaultSort;
  dialogOpen.value = false;
  detailLoading.value = false;
  banner.value = '';
});

const filters = computed<AdminMasterListQuery>(() => {
  const value: AdminMasterListQuery = {
    page: page.value,
    page_size: pageSize.value,
    sort: sort.value,
  };
  if (search.value) value.q = search.value;
  if (statusFilter.value !== 'all') value.active = statusFilter.value;
  if (parentFilter.value !== '') value.parent_id = Number(parentFilter.value);
  return value;
});

/* Data --------------------------------------------------------------------------------------------------------- */

const { data, isPending, isError, error, refetch, isFetching } = useQuery({
  queryKey: computed(() => ['admin', 'master', entity.value, filters.value]),
  queryFn: () => listAdminMaster(entity.value, filters.value),
  placeholderData: keepPreviousData,
});

const referenceQuery = useQuery({
  queryKey: ['admin', 'master-reference'],
  queryFn: getAdminMasterReference,
});

const reference = computed(
  () =>
    referenceQuery.data.value ?? {
      departments: [],
      states: [],
      insurers: [],
      classifications: [],
    },
);

const rows = computed(() => data.value?.data ?? []);
const total = computed(() => data.value?.meta.total ?? 0);
const totalPages = computed(() => Math.max(1, Math.ceil(total.value / pageSize.value)));
const showingFrom = computed(() => (total.value === 0 ? 0 : (page.value - 1) * pageSize.value + 1));
const showingTo = computed(() => Math.min(page.value * pageSize.value, total.value));
const showDetails = computed(() =>
  ['department', 'insurer', 'handler', 'tat-threshold', 'document-type'].includes(entity.value),
);
const showUsage = computed(() => entity.value !== 'tat-threshold');
const columnCount = computed(
  () => 3 + (config.value.parent ? 1 : 0) + (showDetails.value ? 1 : 0) + (showUsage.value ? 1 : 0),
);

const primaryLabel = computed(() =>
  entity.value === 'handler' || entity.value === 'tat-threshold' ? 'Name' : 'Code & name',
);

const errorMessage = computed(() => {
  const value = error.value;
  if (value instanceof ApiError && value.code === 'FORBIDDEN') {
    return 'Your role does not have access to master data.';
  }
  return value instanceof Error ? value.message : 'Could not load the master data.';
});

function goToPage(target: number): void {
  page.value = Math.min(Math.max(1, target), totalPages.value);
}

function usageText(usage: AdminMasterUsage[]): string {
  return usage.map((entry) => `${formatQuantity(entry.count)} ${entry.label}`).join(' · ');
}

/* Options ------------------------------------------------------------------------------------------------------ */

type PickerOption = { id: number; label: string; is_active: boolean };

function sourceOptions(source: MasterOptionSource): PickerOption[] {
  switch (source) {
    case 'departments':
      return reference.value.departments.map((row) => ({
        id: row.id,
        label: `${row.code} · ${row.name}`,
        is_active: row.is_active,
      }));
    case 'states':
      return reference.value.states.map((row) => ({
        id: row.id,
        label: `${row.code} · ${row.name}`,
        is_active: row.is_active,
      }));
    case 'insurers':
      return reference.value.insurers.map((row) => ({
        id: row.id,
        label: `${row.code} · ${row.name}`,
        is_active: row.is_active,
      }));
    case 'classifications':
      return reference.value.classifications.map((row) => ({
        id: row.id,
        label: `${row.code}${row.description === null ? '' : ` — ${row.description}`}`,
        is_active: row.is_active,
      }));
  }
}

function fieldOptions(field: MasterField): PickerOption[] {
  return field.optionsFrom ? sourceOptions(field.optionsFrom) : [];
}

const parentOptions = computed<PickerOption[]>(() =>
  config.value.parent ? sourceOptions(config.value.parent.source) : [],
);

function optionLabel(option: PickerOption): string {
  return option.is_active ? option.label : `${option.label} (inactive)`;
}

function optionDisabled(field: MasterField, option: PickerOption): boolean {
  return !option.is_active && form[field.key] !== String(option.id);
}

/* Page banner --------------------------------------------------------------------------------------------------- */

type BannerTone = 'success' | 'warning' | 'error';
const banner = ref('');
const bannerTone = ref<BannerTone>('success');

function showBanner(message: string, tone: BannerTone = 'success'): void {
  banner.value = message;
  bannerTone.value = tone;
}

function messageOf(value: unknown): string {
  if (value instanceof ApiError) return value.message;
  return value instanceof Error ? value.message : 'Something went wrong.';
}

function todayInKualaLumpur(): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kuala_Lumpur',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

/* Dialog and form ---------------------------------------------------------------------------------------------- */

type FormState = Record<string, string>;

const form = reactive<FormState>({});
const dialogOpen = ref(false);
const editing = ref<AdminMasterRow | null>(null);
const editingDetail = ref<AdminMasterDetail | null>(null);
const detailLoading = ref(false);
const saving = ref(false);
const actionBusy = ref(false);
const formError = ref('');
const formNote = ref('');
const confirmDeactivate = ref(false);

function blankForm(): FormState {
  const state: FormState = {};
  for (const field of masterFields(config.value)) {
    state[field.key] = field.defaultToday ? todayInKualaLumpur() : '';
  }
  return state;
}

function resetForm(): void {
  for (const key of Object.keys(form)) delete form[key];
  Object.assign(form, blankForm());
}

function fillForm(detail: AdminMasterDetail): void {
  for (const field of masterFields(config.value)) {
    const raw = (detail as unknown as Record<string, unknown>)[field.key];
    form[field.key] = raw === null || raw === undefined ? '' : String(raw);
  }
}

function openCreate(): void {
  editing.value = null;
  editingDetail.value = null;
  resetForm();
  formError.value = '';
  formNote.value = '';
  confirmDeactivate.value = false;
  dialogOpen.value = true;
}

async function openEdit(row: AdminMasterRow): Promise<void> {
  editing.value = row;
  editingDetail.value = null;
  resetForm();
  formError.value = '';
  formNote.value = '';
  confirmDeactivate.value = false;
  dialogOpen.value = true;
  detailLoading.value = true;
  try {
    const detail = await getAdminMaster(entity.value, row.id);
    editingDetail.value = detail;
    fillForm(detail);
  } catch (value) {
    formError.value = messageOf(value);
  } finally {
    detailLoading.value = false;
  }
}

function closeDialog(): void {
  if (saving.value || actionBusy.value) return;
  dialogOpen.value = false;
  confirmDeactivate.value = false;
}

function validate(): string | null {
  for (const field of masterFields(config.value)) {
    const value = form[field.key]?.trim() ?? '';
    if (field.required && value.length === 0) return `${field.label} is required.`;
    if (value.length === 0) continue;

    if (field.type === 'number') {
      const number = Number(value);
      if (!Number.isFinite(number)) return `${field.label} must be a number.`;
      if (field.min !== undefined && number < field.min) return `${field.label} must be at least ${String(field.min)}.`;
      if (field.max !== undefined && number > field.max) return `${field.label} must be at most ${String(field.max)}.`;
    }

    if (field.type === 'email' && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) {
      return 'Enter a valid email address.';
    }
  }

  if (entity.value === 'tat-threshold') {
    const alert = Number(form['alert_days']);
    const max = Number(form['max_days']);
    const from = form['effective_from'] ?? '';
    const to = (form['effective_to'] ?? '').trim();
    if (alert > max) return 'Alert days cannot exceed maximum days.';
    if (to.length > 0 && to < from) return 'The end date cannot be before the start date.';
  }

  return null;
}

function buildPayload(): Record<string, unknown> {
  const payload: Record<string, unknown> = {};
  for (const field of masterFields(config.value)) {
    const raw = form[field.key]?.trim() ?? '';
    if (raw.length === 0) {
      if (field.nullable) payload[field.key] = null;
      continue;
    }
    if (field.type === 'number' || field.type === 'select') payload[field.key] = Number(raw);
    else payload[field.key] = raw;
  }
  return payload;
}

async function refresh(): Promise<void> {
  await queryClient.invalidateQueries({ queryKey: ['admin', 'master', entity.value] });
  await Promise.all([
    queryClient.invalidateQueries({ queryKey: ['admin', 'master-reference'] }),
    queryClient.invalidateQueries({ queryKey: ['admin', 'overview'] }),
    queryClient.invalidateQueries({ queryKey: ['admin', 'user-reference'] }),
    // Every picker and screen that derives a label from master data.
    queryClient.invalidateQueries({ queryKey: ['reference'] }),
    queryClient.invalidateQueries({ queryKey: ['branches'] }),
    queryClient.invalidateQueries({ queryKey: ['assignees'] }),
    queryClient.invalidateQueries({ queryKey: ['casefiles'] }),
    queryClient.invalidateQueries({ queryKey: ['casefile'] }),
  ]);
}

async function submit(): Promise<void> {
  const problem = validate();
  if (problem) {
    formError.value = problem;
    return;
  }

  saving.value = true;
  formError.value = '';
  formNote.value = '';

  try {
    const payload = buildPayload();
    if (editing.value === null) {
      await createAdminMaster(entity.value, payload);
      dialogOpen.value = false;
      page.value = 1;
      await refresh();
      showBanner(`${config.value.singular[0]?.toUpperCase() ?? ''}${config.value.singular.slice(1)} created.`);
      return;
    }

    const updated = await updateAdminMaster(entity.value, editing.value.id, payload);
    dialogOpen.value = false;
    await refresh();
    showBanner(`${updated.name} updated.`);
  } catch (value) {
    formError.value = messageOf(value);
  } finally {
    saving.value = false;
  }
}

async function toggleStatus(): Promise<void> {
  const row = editing.value;
  if (!row) return;

  actionBusy.value = true;
  formError.value = '';
  try {
    await updateAdminMaster(entity.value, row.id, { is_active: !row.is_active });
    confirmDeactivate.value = false;
    dialogOpen.value = false;
    await refresh();
    showBanner(
      row.is_active ? `${row.name} deactivated. It no longer appears in new pickers.` : `${row.name} reactivated.`,
    );
  } catch (value) {
    formError.value = messageOf(value);
  } finally {
    actionBusy.value = false;
  }
}
</script>

<template>
  <AdminPageHeader :title="config.title" :lede="config.lede">
    <template #actions>
      <button class="btn btn-primary" type="button" @click="openCreate">New {{ config.singular }}</button>
    </template>
  </AdminPageHeader>

  <div class="admin-stack">
    <div v-if="banner" class="admin-banner" :class="`is-${bannerTone}`" role="status">
      <span>{{ banner }}</span>
      <button class="btn-link" type="button" @click="banner = ''">Dismiss</button>
    </div>

    <div v-if="isError" class="admin-state is-error" role="alert">
      <p>{{ errorMessage }}</p>
      <div>
        <button class="btn btn-secondary btn-sm" type="button" @click="refetch()">Try again</button>
      </div>
    </div>

    <AdminPanel
      v-else
      title="All records"
      subtitle="Select a row to edit. Deactivation hides it from new pickers; history is kept."
      :icon="config.icon"
      :tone="config.tone"
      flush
    >
      <template #badge>
        <span class="admin-chip">{{ isPending ? 'Loading…' : formatQuantity(total) + ' ' + config.plural }}</span>
      </template>

      <div class="admin-toolbar is-inset">
        <label class="admin-search-wrap">
          <svg class="admin-search-icon" viewBox="0 0 24 24" aria-hidden="true">
            <circle cx="11" cy="11" r="6" />
            <path d="m16 16 5 5" />
          </svg>
          <span class="visually-hidden">Search {{ config.plural }}</span>
          <input
            v-model="searchInput"
            class="input admin-search"
            type="search"
            :placeholder="config.searchPlaceholder"
            autocomplete="off"
          />
        </label>

        <select v-model="statusFilter" class="input admin-select" aria-label="Filter by status">
          <option value="all">All statuses</option>
          <option value="true">Active</option>
          <option value="false">Inactive</option>
        </select>

        <select
          v-if="config.parent"
          v-model="parentFilter"
          class="input admin-select"
          :aria-label="`Filter by ${config.parent.label}`"
        >
          <option value="">{{ config.parent.placeholder }}</option>
          <option v-for="option in parentOptions" :key="option.id" :value="String(option.id)">
            {{ option.label }}{{ option.is_active ? '' : ' (inactive)' }}
          </option>
        </select>

        <select v-model="sort" class="input admin-select" aria-label="Sort rows">
          <option v-for="choice in config.sortOptions" :key="choice.value" :value="choice.value">
            {{ choice.label }}
          </option>
        </select>
      </div>

      <div class="admin-table-wrap" :class="{ 'is-busy': isFetching }">
        <table class="admin-table master-table">
          <colgroup>
            <col style="width: 26%" />
            <col v-if="config.parent" style="width: 16%" />
            <col v-if="showDetails" style="width: 18%" />
            <col v-if="showUsage" style="width: 18%" />
            <col style="width: 10%" />
            <col style="width: 12%" />
          </colgroup>
          <thead>
            <tr>
              <th scope="col">{{ primaryLabel }}</th>
              <th v-if="config.parent" scope="col">{{ config.parent.label }}</th>
              <th v-if="showDetails" scope="col">Details</th>
              <th v-if="showUsage" scope="col">Usage</th>
              <th scope="col">Status</th>
              <th scope="col">Updated</th>
            </tr>
          </thead>

          <tbody v-if="isPending">
            <tr v-for="index in 6" :key="index" aria-hidden="true">
              <td :colspan="columnCount"><span class="admin-skeleton" style="width: 70%"></span></td>
            </tr>
          </tbody>

          <tbody v-else-if="rows.length === 0">
            <tr>
              <td :colspan="columnCount" class="admin-empty">
                No {{ config.plural }} match these filters.
                <button
                  v-if="search || statusFilter !== 'all' || parentFilter"
                  class="btn-link"
                  type="button"
                  @click="
                    searchInput = '';
                    search = '';
                    statusFilter = 'all';
                    parentFilter = '';
                  "
                >
                  Clear filters
                </button>
              </td>
            </tr>
          </tbody>

          <tbody v-else>
            <tr v-for="row in rows" :key="row.id" tabindex="0" @click="openEdit(row)" @keydown.enter="openEdit(row)">
              <td :data-label="primaryLabel">
                <div v-if="row.code" class="cell-code">{{ row.code }}</div>
                <div class="cell-strong">{{ row.name }}</div>
              </td>
              <td v-if="config.parent" :data-label="config.parent.label">{{ row.parent ?? '—' }}</td>
              <td v-if="showDetails" data-label="Details">{{ row.secondary ?? '—' }}</td>
              <td v-if="showUsage" data-label="Usage">
                <span v-if="row.usage.length" class="cell-sub">{{ usageText(row.usage) }}</span>
                <span v-else>—</span>
              </td>
              <td data-label="Status">
                <span class="admin-status" :class="row.is_active ? 'is-active' : 'is-inactive'">
                  <span class="dot"></span>{{ row.is_active ? 'Active' : 'Inactive' }}
                </span>
              </td>
              <td data-label="Updated">{{ formatTimestamp(row.updated_at) }}</td>
            </tr>
          </tbody>
        </table>
      </div>

      <template #footer>
        <div class="admin-footer">
          <span>{{ formatQuantity(showingFrom) }}–{{ formatQuantity(showingTo) }} of {{ formatQuantity(total) }}</span>
          <div class="admin-pager">
            <label class="page-size">
              <span>Rows</span>
              <select v-model.number="pageSize" class="input input-size">
                <option :value="25">25</option>
                <option :value="50">50</option>
                <option :value="100">100</option>
              </select>
            </label>
            <button class="btn btn-secondary btn-xs" type="button" :disabled="page <= 1" @click="goToPage(1)">
              « First
            </button>
            <button class="btn btn-secondary btn-xs" type="button" :disabled="page <= 1" @click="goToPage(page - 1)">
              Previous
            </button>
            <span class="page-label">Page {{ page }} of {{ totalPages }}</span>
            <button
              class="btn btn-secondary btn-xs"
              type="button"
              :disabled="page >= totalPages"
              @click="goToPage(page + 1)"
            >
              Next
            </button>
            <button
              class="btn btn-secondary btn-xs"
              type="button"
              :disabled="page >= totalPages"
              @click="goToPage(totalPages)"
            >
              Last »
            </button>
          </div>
        </div>
      </template>
    </AdminPanel>
  </div>

  <AppDialog
    v-if="dialogOpen"
    :title="editing ? `Edit ${config.singular}` : `New ${config.singular}`"
    :subtitle="editing ? config.editSubtitle : config.createSubtitle"
    :tone="editing ? 'warning' : 'info'"
    wide
    @close="closeDialog"
  >
    <div v-if="detailLoading" class="admin-state">
      <span class="admin-skeleton" style="width: 60%"></span>
      <span class="admin-skeleton" style="width: 90%; margin-top: 10px"></span>
      <span class="admin-skeleton" style="width: 45%; margin-top: 10px"></span>
    </div>

    <template v-else>
      <section
        v-for="section in config.sections"
        :key="section.title"
        class="admin-form-section"
        :class="`tone-${config.tone}`"
      >
        <header class="admin-form-section-head">
          <h3>{{ section.title }}</h3>
        </header>
        <div class="admin-form-section-body">
          <div class="admin-form-grid">
            <label
              v-for="field in section.fields"
              :key="field.key"
              class="field"
              :class="{ 'span-2': field.span === 2 }"
            >
              <span class="field-label">{{ field.label }}</span>

              <textarea
                v-if="field.type === 'textarea'"
                v-model="form[field.key]"
                class="input is-textarea"
                :aria-label="field.label"
                :maxlength="field.maxLength"
                :placeholder="field.placeholder"
              ></textarea>

              <select
                v-else-if="field.type === 'select'"
                v-model="form[field.key]"
                class="input"
                :aria-label="field.label"
                :required="field.required"
              >
                <option value="">Select {{ field.label.toLowerCase() }}</option>
                <option
                  v-for="option in fieldOptions(field)"
                  :key="option.id"
                  :value="String(option.id)"
                  :disabled="optionDisabled(field, option)"
                >
                  {{ optionLabel(option) }}
                </option>
              </select>

              <input
                v-else
                v-model="form[field.key]"
                class="input"
                :aria-label="field.label"
                :type="field.type"
                :maxlength="field.maxLength"
                :min="field.min"
                :max="field.max"
                :placeholder="field.placeholder"
                :required="field.required"
                autocomplete="off"
              />

              <span v-if="field.hint" class="field-hint">{{ field.hint }}</span>
            </label>
          </div>
        </div>
      </section>

      <p class="form-note">{{ config.referenceNote }}</p>
      <p v-if="formError" class="form-error" role="alert">{{ formError }}</p>
      <p v-if="formNote" class="admin-banner is-success" role="status">{{ formNote }}</p>

      <div v-if="confirmDeactivate" class="admin-inline-danger">
        <span v-if="entity === 'tat-threshold'">
          Close {{ editing?.name }} today? The row stays in history; only the open window ends.
        </span>
        <span v-else>
          Deactivate {{ editing?.name }}? It disappears from new pickers; existing records keep resolving.
        </span>
        <div class="confirm-actions">
          <button class="btn btn-secondary btn-xs" type="button" @click="confirmDeactivate = false">Cancel</button>
          <button class="btn btn-danger btn-xs" type="button" :disabled="actionBusy" @click="toggleStatus">
            {{ actionBusy ? 'Saving…' : entity === 'tat-threshold' ? 'Close window' : 'Deactivate' }}
          </button>
        </div>
      </div>
    </template>

    <template #footer>
      <div class="admin-dialog-actions">
        <template v-if="editing && !detailLoading">
          <button
            v-if="editing.is_active"
            class="btn btn-danger btn-sm"
            type="button"
            :disabled="actionBusy || saving"
            @click="confirmDeactivate = true"
          >
            {{ entity === 'tat-threshold' ? 'Close window' : 'Deactivate' }}
          </button>
          <button
            v-else
            class="btn btn-secondary btn-sm"
            type="button"
            :disabled="actionBusy || saving"
            @click="toggleStatus"
          >
            {{ actionBusy ? 'Saving…' : 'Reactivate' }}
          </button>
        </template>
      </div>
      <button class="btn btn-secondary" type="button" :disabled="saving" @click="closeDialog">Cancel</button>
      <button class="btn btn-primary" type="button" :disabled="saving || actionBusy || detailLoading" @click="submit">
        {{ saving ? 'Saving…' : editing ? 'Save changes' : `Create ${config.singular}` }}
      </button>
    </template>
  </AppDialog>
</template>

<style scoped>
.master-table thead th {
  padding: 9px 12px;
}

.master-table .cell-code {
  color: var(--color-ash-gray);
  font-family: var(--font-mono);
  font-size: 10px;
  letter-spacing: 0.2px;
}

.input.is-textarea {
  height: auto;
  min-height: 70px;
  padding: 10px var(--space-12);
  resize: vertical;
}

.input-size {
  width: 66px;
  height: 26px;
  padding: 0 4px;
  font-size: 11px;
}

.page-size {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}

.page-label {
  padding: 0 6px;
  white-space: nowrap;
}

.admin-table-wrap.is-busy {
  opacity: 0.65;
  transition: opacity 120ms ease;
}

.admin-dialog-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-8);
  margin-right: auto;
}

.confirm-actions {
  display: flex;
  gap: var(--space-6);
}

@media (max-width: 560px) {
  .admin-dialog-actions {
    flex-basis: 100%;
  }
}

@media (max-width: 820px) {
  .master-table td:first-child {
    display: block;
  }
}
</style>
