<script setup lang="ts">
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/vue-query';
import { computed, reactive, ref, watch } from 'vue';

import {
  createAdminBulletin,
  getAdminBulletinReference,
  listAdminBulletins,
  updateAdminBulletin,
} from '../../api/admin';
import { ApiError } from '../../api/client';
import AdminPageHeader from '../../components/AdminPageHeader.vue';
import AdminPanel from '../../components/AdminPanel.vue';
import AppDialog from '../../components/AppDialog.vue';
import { formatQuantity, formatTimestamp } from '../../lib/format';
import { roleLabel } from '../../lib/roles';
import { useAuthStore } from '../../stores/auth';

import type {
  AdminBulletin,
  AdminBulletinCreate,
  AdminBulletinListQuery,
  AdminBulletinStatus,
  BulletinSeverity,
  RoleCode,
} from '@aasb/contracts';

const auth = useAuthStore();
const queryClient = useQueryClient();

/* Filters ------------------------------------------------------------------------------------------------------ */

const searchInput = ref('');
const search = ref('');
const statusFilter = ref<AdminBulletinStatus | ''>('');
const severityFilter = ref<BulletinSeverity | ''>('');
const page = ref(1);
const pageSize = ref(25);

let debounce: ReturnType<typeof setTimeout> | undefined;
watch(searchInput, (value) => {
  clearTimeout(debounce);
  debounce = setTimeout(() => {
    search.value = value.trim();
    page.value = 1;
  }, 250);
});

watch([statusFilter, severityFilter], () => {
  page.value = 1;
});

watch(pageSize, () => {
  page.value = 1;
});

const filters = computed<AdminBulletinListQuery>(() => {
  const value: AdminBulletinListQuery = { page: page.value, page_size: pageSize.value };
  if (search.value) value.q = search.value;
  if (statusFilter.value) value.status = statusFilter.value;
  if (severityFilter.value) value.severity = severityFilter.value;
  return value;
});

const { data, isPending, isError, error, refetch, isFetching } = useQuery({
  queryKey: computed(() => ['admin', 'bulletins', filters.value]),
  queryFn: () => listAdminBulletins(filters.value),
  placeholderData: keepPreviousData,
  enabled: computed(() => auth.hasPermission('admin.masterdata')),
});

const referenceQuery = useQuery({
  queryKey: ['admin', 'bulletin-reference'],
  queryFn: getAdminBulletinReference,
  enabled: computed(() => auth.hasPermission('admin.masterdata')),
});

const rows = computed(() => data.value?.data ?? []);
const total = computed(() => data.value?.meta.total ?? 0);
const totalPages = computed(() => Math.max(1, Math.ceil(total.value / pageSize.value)));
const showingFrom = computed(() => (total.value === 0 ? 0 : (page.value - 1) * pageSize.value + 1));
const showingTo = computed(() => Math.min(page.value * pageSize.value, total.value));

const roles = computed(() => referenceQuery.data.value?.roles ?? []);
const branches = computed(() => referenceQuery.data.value?.branches ?? []);

const errorMessage = computed(() => {
  const value = error.value;
  if (value instanceof ApiError && value.code === 'FORBIDDEN') {
    return 'Your role does not have access to bulletins.';
  }
  return value instanceof Error ? value.message : 'Could not load bulletins.';
});

function goToPage(target: number): void {
  page.value = Math.min(Math.max(1, target), totalPages.value);
}

/* Labels and formatting ---------------------------------------------------------------------------------------- */

const STATUS_LABELS: Record<AdminBulletinStatus, string> = {
  ACTIVE: 'Active',
  SCHEDULED: 'Scheduled',
  EXPIRED: 'Expired',
  INACTIVE: 'Inactive',
};

const SEVERITY_LABELS: Record<BulletinSeverity, string> = {
  info: 'Info',
  warning: 'Warning',
  critical: 'Critical',
};

function branchName(id: number): string {
  return branches.value.find((branch) => branch.id === id)?.name ?? `Branch ${String(id)}`;
}

function audienceLabel(item: AdminBulletin): string {
  if (item.audience_roles.length === 0 && item.audience_branch_ids.length === 0) return 'Everyone';
  const roleText = item.audience_roles.map((role) => roleLabel(role)).join(', ');
  const branchText = item.audience_branch_ids.map(branchName).join(', ');
  return [roleText, branchText].filter((part) => part.length > 0).join(' - ');
}

function windowLabel(item: AdminBulletin): string {
  if (!item.starts_at && !item.expires_at) return 'Always';
  if (item.starts_at && item.expires_at)
    return `${formatTimestamp(item.starts_at)} to ${formatTimestamp(item.expires_at)}`;
  if (item.starts_at) return `From ${formatTimestamp(item.starts_at)}`;
  return `Until ${formatTimestamp(item.expires_at as string)}`;
}

/* Page banner -------------------------------------------------------------------------------------------------- */

type BannerTone = 'success' | 'warning' | 'error';
const banner = ref('');
const bannerTone = ref<BannerTone>('success');

function showBanner(message: string, tone: BannerTone = 'success'): void {
  banner.value = message;
  bannerTone.value = tone;
}

function messageOf(value: unknown): string {
  return value instanceof Error ? value.message : 'Something went wrong.';
}

/* Dialog ------------------------------------------------------------------------------------------------------- */

type FormState = {
  title: string;
  body: string;
  severity: BulletinSeverity;
  audience_roles: RoleCode[];
  audience_branch_ids: number[];
  starts_at: string;
  expires_at: string;
  is_active: boolean;
};

function blankForm(): FormState {
  return {
    title: '',
    body: '',
    severity: 'info',
    audience_roles: [],
    audience_branch_ids: [],
    starts_at: '',
    expires_at: '',
    is_active: true,
  };
}

function toLocalInput(value: string | null): string {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}

function toIso(value: string): string | null {
  return value.trim() ? new Date(value).toISOString() : null;
}

const formOpen = ref(false);
const form = reactive<FormState>(blankForm());
const editing = ref<AdminBulletin | null>(null);
const saving = ref(false);
const actionBusy = ref(false);
const formError = ref('');
const confirmDeactivate = ref(false);

const isEditing = computed(() => editing.value !== null);

function openCreate(): void {
  Object.assign(form, blankForm());
  editing.value = null;
  formError.value = '';
  confirmDeactivate.value = false;
  formOpen.value = true;
}

function openEdit(item: AdminBulletin): void {
  Object.assign(form, {
    title: item.title,
    body: item.body,
    severity: item.severity,
    audience_roles: [...item.audience_roles],
    audience_branch_ids: [...item.audience_branch_ids],
    starts_at: toLocalInput(item.starts_at),
    expires_at: toLocalInput(item.expires_at),
    is_active: item.is_active,
  });
  editing.value = item;
  formError.value = '';
  confirmDeactivate.value = false;
  formOpen.value = true;
}

function closeForm(): void {
  if (saving.value || actionBusy.value) return;
  formOpen.value = false;
}

function validate(): string | null {
  if (form.title.trim().length < 3) return 'Give the notice a title of at least three characters.';
  if (form.body.trim().length < 3) return 'Write the notice body.';
  if (form.starts_at && form.expires_at && new Date(form.starts_at) >= new Date(form.expires_at)) {
    return 'The expiry must be after the start.';
  }
  return null;
}

function payload(): AdminBulletinCreate {
  return {
    title: form.title.trim(),
    body: form.body.trim(),
    severity: form.severity,
    audience_roles: [...form.audience_roles],
    audience_branch_ids: [...form.audience_branch_ids],
    starts_at: toIso(form.starts_at),
    expires_at: toIso(form.expires_at),
    is_active: form.is_active,
  };
}

async function refresh(): Promise<void> {
  await Promise.all([
    queryClient.invalidateQueries({ queryKey: ['admin', 'bulletins'] }),
    queryClient.invalidateQueries({ queryKey: ['public', 'bulletins'] }),
    queryClient.invalidateQueries({ queryKey: ['bulletins', 'workspace'] }),
    queryClient.invalidateQueries({ queryKey: ['admin', 'audit'] }),
  ]);
}

async function submit(): Promise<void> {
  if (saving.value) return;
  const problem = validate();
  if (problem) {
    formError.value = problem;
    return;
  }

  saving.value = true;
  formError.value = '';

  try {
    if (editing.value) await updateAdminBulletin(editing.value.id, payload());
    else await createAdminBulletin(payload());

    await refresh();
    showBanner(editing.value ? 'Bulletin saved.' : 'Bulletin created.');
    formOpen.value = false;
  } catch (value) {
    formError.value = messageOf(value);
  } finally {
    saving.value = false;
  }
}

async function toggleStatus(): Promise<void> {
  const item = editing.value;
  if (!item || actionBusy.value) return;

  actionBusy.value = true;
  formError.value = '';
  try {
    await updateAdminBulletin(item.id, { is_active: !item.is_active });
    await refresh();
    showBanner(item.is_active ? 'Bulletin deactivated.' : 'Bulletin reactivated.');
    formOpen.value = false;
  } catch (value) {
    formError.value = messageOf(value);
  } finally {
    actionBusy.value = false;
  }
}
</script>

<template>
  <AdminPageHeader
    title="Bulletins"
    lede="Tenant notices for the sign-in board and the workspace. An empty audience means everyone; role and branch targets stay inside the signed-in app."
  >
    <template #actions>
      <button class="btn btn-primary" type="button" @click="openCreate">New bulletin</button>
    </template>
  </AdminPageHeader>

  <div class="admin-stack">
    <div v-if="banner" class="admin-banner" :class="`is-${bannerTone}`" role="status">
      <span>{{ banner }}</span>
      <button class="btn-link" type="button" @click="banner = ''">Dismiss</button>
    </div>

    <div class="admin-toolbar">
      <label class="admin-search-wrap">
        <svg class="admin-search-icon" viewBox="0 0 24 24" aria-hidden="true">
          <circle cx="11" cy="11" r="6" />
          <path d="m16 16 5 5" />
        </svg>
        <span class="visually-hidden">Search bulletin title or body</span>
        <input
          v-model="searchInput"
          class="input admin-search"
          type="search"
          placeholder="Title or body"
          autocomplete="off"
        />
      </label>

      <select v-model="statusFilter" class="input admin-select" aria-label="Filter by status">
        <option value="">All statuses</option>
        <option value="ACTIVE">Active</option>
        <option value="SCHEDULED">Scheduled</option>
        <option value="EXPIRED">Expired</option>
        <option value="INACTIVE">Inactive</option>
      </select>

      <select v-model="severityFilter" class="input admin-select" aria-label="Filter by severity">
        <option value="">All severities</option>
        <option value="info">Info</option>
        <option value="warning">Warning</option>
        <option value="critical">Critical</option>
      </select>
    </div>

    <div v-if="isError" class="admin-state is-error" role="alert">
      <p>{{ errorMessage }}</p>
      <div>
        <button class="btn btn-secondary btn-sm" type="button" @click="refetch()">Try again</button>
      </div>
    </div>

    <AdminPanel
      v-else
      title="Notices"
      subtitle="Select a row to edit it. Deactivate when a notice should stop showing; nothing is deleted."
      icon="megaphone"
      tone="rose"
      flush
    >
      <template #badge>
        <span class="admin-chip">{{ isPending ? 'Loading...' : formatQuantity(total) + ' notices' }}</span>
      </template>

      <div class="admin-table-wrap" :class="{ 'is-busy': isFetching }">
        <table class="admin-table">
          <colgroup>
            <col style="width: 30%" />
            <col style="width: 10%" />
            <col style="width: 20%" />
            <col style="width: 18%" />
            <col style="width: 10%" />
            <col style="width: 12%" />
          </colgroup>
          <caption class="visually-hidden">
            Bulletins, newest update first.
          </caption>
          <thead>
            <tr>
              <th scope="col">Notice</th>
              <th scope="col">Severity</th>
              <th scope="col">Audience</th>
              <th scope="col">Window</th>
              <th scope="col">Status</th>
              <th scope="col">Updated</th>
            </tr>
          </thead>

          <tbody v-if="isPending">
            <tr v-for="index in 6" :key="index" aria-hidden="true">
              <td colspan="6"><span class="admin-skeleton" style="width: 70%"></span></td>
            </tr>
          </tbody>

          <tbody v-else-if="rows.length === 0">
            <tr>
              <td colspan="6" class="admin-empty">
                No bulletins match these filters.
                <button
                  v-if="search || statusFilter || severityFilter"
                  class="btn-link"
                  type="button"
                  @click="
                    searchInput = '';
                    search = '';
                    statusFilter = '';
                    severityFilter = '';
                  "
                >
                  Clear filters
                </button>
              </td>
            </tr>
          </tbody>

          <tbody v-else>
            <tr
              v-for="item in rows"
              :key="item.id"
              tabindex="0"
              @click="openEdit(item)"
              @keydown.enter="openEdit(item)"
            >
              <td data-label="Notice">
                <div class="cell-strong">{{ item.title }}</div>
                <div class="cell-sub bulletin-body">{{ item.body }}</div>
              </td>
              <td data-label="Severity">
                <span class="severity-chip" :class="`is-${item.severity}`">{{ SEVERITY_LABELS[item.severity] }}</span>
              </td>
              <td data-label="Audience">
                <div class="cell-sub">{{ audienceLabel(item) }}</div>
                <div v-if="item.creator_name" class="cell-sub">By {{ item.creator_name }}</div>
              </td>
              <td data-label="Window">
                <div class="cell-sub">{{ windowLabel(item) }}</div>
              </td>
              <td data-label="Status">
                <span class="admin-status" :class="`is-${item.status.toLowerCase()}`">
                  <span class="dot"></span>{{ STATUS_LABELS[item.status] }}
                </span>
              </td>
              <td data-label="Updated">{{ formatTimestamp(item.updated_at) }}</td>
            </tr>
          </tbody>
        </table>
      </div>

      <template #footer>
        <div class="admin-footer">
          <span>{{ formatQuantity(showingFrom) }}-{{ formatQuantity(showingTo) }} of {{ formatQuantity(total) }}</span>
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
              First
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
              Last
            </button>
          </div>
        </div>
      </template>
    </AdminPanel>
  </div>

  <AppDialog
    v-if="formOpen"
    :title="isEditing ? 'Edit bulletin' : 'New bulletin'"
    :subtitle="
      isEditing
        ? 'Changes apply on the next refresh of the sign-in board and the workspace.'
        : 'Publish now, schedule a start, or save it inactive as a draft.'
    "
    :tone="isEditing ? 'warning' : 'info'"
    wide
    @close="closeForm"
  >
    <section class="admin-form-section" :class="isEditing ? 'tone-amber' : 'tone-blue'">
      <header class="admin-form-section-head">
        <h3>Notice</h3>
        <span class="form-note">Plain text; line breaks are kept</span>
      </header>
      <div class="admin-form-section-body">
        <div class="admin-form-grid">
          <label class="field span-2">
            <span class="field-label">Title</span>
            <input v-model="form.title" class="input" type="text" maxlength="160" />
          </label>
          <label class="field span-2">
            <span class="field-label">Body</span>
            <textarea v-model="form.body" class="input bulletin-text" rows="6" maxlength="5000"></textarea>
          </label>
          <label class="field">
            <span class="field-label">Severity</span>
            <select v-model="form.severity" class="input">
              <option value="info">Info</option>
              <option value="warning">Warning</option>
              <option value="critical">Critical</option>
            </select>
          </label>
          <label class="field bulletin-live">
            <input v-model="form.is_active" type="checkbox" />
            <span>
              <span class="field-label">Active</span>
              <span class="field-hint">Inactive notices never show, even inside their window.</span>
            </span>
          </label>
        </div>
      </div>
    </section>

    <section class="admin-form-section" :class="isEditing ? 'tone-amber' : 'tone-blue'">
      <header class="admin-form-section-head">
        <h3>Audience and window</h3>
        <span class="form-note">Empty audience means everyone</span>
      </header>
      <div class="admin-form-section-body">
        <div class="admin-form-grid">
          <label class="field">
            <span class="field-label">Starts</span>
            <input v-model="form.starts_at" class="input" type="datetime-local" />
            <span class="field-hint">Leave blank to start immediately.</span>
          </label>
          <label class="field">
            <span class="field-label">Expires</span>
            <input v-model="form.expires_at" class="input" type="datetime-local" />
            <span class="field-hint">Leave blank to keep showing until deactivated.</span>
          </label>
        </div>

        <fieldset class="admin-fieldset">
          <legend>Roles</legend>
          <div class="admin-pick-list">
            <label v-for="role in roles" :key="role.code" class="admin-pick">
              <input v-model="form.audience_roles" type="checkbox" :value="role.code" />
              <span>{{ role.name }}</span>
            </label>
            <p v-if="roles.length === 0" class="form-note">No roles available.</p>
          </div>
        </fieldset>

        <fieldset class="admin-fieldset">
          <legend>Branches</legend>
          <div class="admin-pick-list">
            <label
              v-for="branch in branches"
              :key="branch.id"
              class="admin-pick"
              :class="{ 'is-disabled': !branch.is_active && !form.audience_branch_ids.includes(branch.id) }"
            >
              <input
                v-model="form.audience_branch_ids"
                type="checkbox"
                :value="branch.id"
                :disabled="!branch.is_active && !form.audience_branch_ids.includes(branch.id)"
              />
              <span>{{ branch.name }} <span v-if="!branch.is_active" class="cell-sub">(inactive)</span></span>
            </label>
          </div>
        </fieldset>

        <p class="form-note">
          The sign-in board shows only notices with no role or branch audience. Targeted notices appear for matching
          users inside the workspace.
        </p>
      </div>
    </section>

    <p v-if="formError" class="form-error" role="alert">{{ formError }}</p>

    <div v-if="confirmDeactivate" class="admin-inline-danger">
      <span>Deactivate this bulletin? It stops showing immediately and stays in the history.</span>
      <div class="confirm-actions">
        <button class="btn btn-secondary btn-xs" type="button" @click="confirmDeactivate = false">Keep active</button>
        <button class="btn btn-danger btn-xs" type="button" :disabled="actionBusy" @click="toggleStatus">
          {{ actionBusy ? 'Deactivating...' : 'Deactivate' }}
        </button>
      </div>
    </div>

    <template #footer>
      <div class="admin-dialog-actions">
        <template v-if="isEditing">
          <button
            v-if="editing?.is_active"
            class="btn btn-danger btn-sm"
            type="button"
            :disabled="actionBusy || saving"
            @click="confirmDeactivate = true"
          >
            Deactivate
          </button>
          <button
            v-else
            class="btn btn-secondary btn-sm"
            type="button"
            :disabled="actionBusy || saving"
            @click="toggleStatus"
          >
            Reactivate
          </button>
        </template>
      </div>
      <button class="btn btn-secondary" type="button" :disabled="saving || actionBusy" @click="closeForm">
        Cancel
      </button>
      <button class="btn btn-primary" type="button" :disabled="saving || actionBusy" @click="submit">
        {{ saving ? 'Saving...' : isEditing ? 'Save changes' : 'Publish bulletin' }}
      </button>
    </template>
  </AppDialog>
</template>

<style scoped>
.bulletin-body {
  display: -webkit-box;
  overflow: hidden;
  margin-top: 2px;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
}

.severity-chip {
  display: inline-flex;
  align-items: center;
  height: 20px;
  padding: 0 8px;
  border-radius: var(--radius-pill);
  background: var(--color-info-wash);
  color: var(--color-primary);
  font-size: 10px;
  font-weight: var(--weight-medium);
  letter-spacing: 0.3px;
  text-transform: uppercase;
}

.severity-chip.is-warning {
  background: var(--color-warning-wash);
  color: var(--color-warning-strong);
}

.severity-chip.is-critical {
  background: var(--color-danger-wash);
  color: var(--color-danger);
}

.admin-status.is-scheduled {
  color: var(--color-primary);
}

.admin-status.is-scheduled .dot {
  background: var(--color-primary);
}

.admin-status.is-expired {
  color: var(--color-graphite);
}

.admin-status.is-expired .dot {
  background: var(--color-ash-gray);
}

.bulletin-text {
  min-height: 110px;
  resize: vertical;
  font: inherit;
  line-height: 1.5;
}

.bulletin-live {
  display: flex;
  align-items: flex-start;
  gap: var(--space-8);
}

.bulletin-live input {
  margin-top: 3px;
  accent-color: var(--color-primary);
}

.confirm-actions {
  display: flex;
  gap: var(--space-6);
}

.input-size {
  width: 74px;
}
</style>
