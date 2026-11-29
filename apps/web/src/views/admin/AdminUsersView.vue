<script setup lang="ts">
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/vue-query';
import { computed, reactive, ref, watch } from 'vue';

import {
  createAdminUser,
  getAdminRoles,
  getAdminUserReference,
  listAdminUsers,
  resetAdminUserMfa,
  sendAdminUserReset,
  setAdminUserStatus,
  updateAdminUser,
} from '../../api/admin';
import { ApiError } from '../../api/client';
import AdminPageHeader from '../../components/AdminPageHeader.vue';
import AdminPanel from '../../components/AdminPanel.vue';
import AppDialog from '../../components/AppDialog.vue';
import { formatQuantity, formatTimestamp } from '../../lib/format';
import { roleLabel, sortRoles } from '../../lib/roles';
import { useAuthStore } from '../../stores/auth';

import type { AdminUser, AdminUserListQuery, AdminUserUpdate, RoleCode } from '@aasb/contracts';

const auth = useAuthStore();
const queryClient = useQueryClient();

const isSuper = computed(() => auth.user?.roles.includes('super_admin') ?? false);

/* Filters ------------------------------------------------------------------------------------------------------ */

const searchInput = ref('');
const search = ref('');
const roleFilter = ref<RoleCode | ''>('');
const branchFilter = ref<number | ''>('');
const departmentFilter = ref<number | ''>('');
const statusFilter = ref<'all' | 'true' | 'false'>('all');
const page = ref(1);
const pageSize = ref(25);
const sort = ref('username');

let debounce: ReturnType<typeof setTimeout> | undefined;
watch(searchInput, (value) => {
  clearTimeout(debounce);
  debounce = setTimeout(() => {
    search.value = value.trim();
    page.value = 1;
  }, 250);
});

watch([roleFilter, branchFilter, departmentFilter, statusFilter], () => {
  page.value = 1;
});

watch(pageSize, () => {
  page.value = 1;
});

watch(sort, () => {
  page.value = 1;
});

type SortKey = 'username' | 'full_name' | 'email' | 'active' | 'last_seen';

const SORT_CHOICES: ReadonlyArray<{ value: string; label: string }> = [
  { value: 'username', label: 'Username A–Z' },
  { value: '-username', label: 'Username Z–A' },
  { value: 'full_name', label: 'Name A–Z' },
  { value: '-full_name', label: 'Name Z–A' },
  { value: 'email', label: 'Email A–Z' },
  { value: 'active', label: 'Active first' },
  { value: '-active', label: 'Inactive first' },
  { value: 'last_seen', label: 'Last seen oldest' },
  { value: '-last_seen', label: 'Last seen newest' },
];

const DEFAULT_DESC = new Set<SortKey>(['last_seen']);

const sortState = computed(() => {
  const descending = sort.value.startsWith('-');
  return { key: (descending ? sort.value.slice(1) : sort.value) as SortKey, descending };
});

function isSorted(key: SortKey): boolean {
  return sortState.value.key === key;
}

function ariaSort(key: SortKey): 'ascending' | 'descending' | 'none' {
  if (!isSorted(key)) return 'none';
  return sortState.value.descending ? 'descending' : 'ascending';
}

function sortBy(key: SortKey): void {
  if (isSorted(key)) sort.value = sortState.value.descending ? key : `-${key}`;
  else sort.value = DEFAULT_DESC.has(key) ? `-${key}` : key;
  page.value = 1;
}

const filters = computed<AdminUserListQuery>(() => {
  const value: AdminUserListQuery = {
    page: page.value,
    page_size: pageSize.value,
    sort: sort.value,
  };
  if (search.value) value.q = search.value;
  if (roleFilter.value) value.role = roleFilter.value;
  if (branchFilter.value !== '') value.branch_id = Number(branchFilter.value);
  if (departmentFilter.value !== '') value.department_id = Number(departmentFilter.value);
  if (statusFilter.value !== 'all') value.active = statusFilter.value;
  return value;
});

/* Data --------------------------------------------------------------------------------------------------------- */

const { data, isPending, isError, error, refetch, isFetching } = useQuery({
  queryKey: computed(() => ['admin', 'users', filters.value]),
  queryFn: () => listAdminUsers(filters.value),
  placeholderData: keepPreviousData,
  enabled: computed(() => auth.hasPermission('admin.users')),
});

const rolesQuery = useQuery({
  queryKey: ['admin', 'roles'],
  queryFn: getAdminRoles,
  enabled: computed(() => auth.hasPermission('admin.users')),
});

const referenceQuery = useQuery({
  queryKey: ['admin', 'user-reference'],
  queryFn: getAdminUserReference,
  enabled: computed(() => auth.hasPermission('admin.users')),
});

const rows = computed(() => data.value?.data ?? []);
const total = computed(() => data.value?.meta.total ?? 0);
const totalPages = computed(() => Math.max(1, Math.ceil(total.value / pageSize.value)));
const showingFrom = computed(() => (total.value === 0 ? 0 : (page.value - 1) * pageSize.value + 1));
const showingTo = computed(() => Math.min(page.value * pageSize.value, total.value));

const roleOptions = computed(() => rolesQuery.data.value ?? []);
const branches = computed(() => referenceQuery.data.value?.branches ?? []);
const departments = computed(() => referenceQuery.data.value?.departments ?? []);

const errorMessage = computed(() => {
  const value = error.value;
  if (value instanceof ApiError && value.code === 'FORBIDDEN') {
    return 'Your role does not have access to user management.';
  }
  return value instanceof Error ? value.message : 'Could not load users.';
});

function goToPage(target: number): void {
  page.value = Math.min(Math.max(1, target), totalPages.value);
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

/* Dialog -------------------------------------------------------------------------------------------------------- */

type FormState = {
  username: string;
  full_name: string;
  email: string;
  phone: string;
  position: string;
  employee_id: string;
  user_code: string;
  nric: string;
  role_codes: RoleCode[];
  branch_ids: number[];
  department_ids: number[];
};

function blankForm(): FormState {
  return {
    username: '',
    full_name: '',
    email: '',
    phone: '',
    position: '',
    employee_id: '',
    user_code: '',
    nric: '',
    role_codes: [],
    branch_ids: [],
    department_ids: [],
  };
}

const formOpen = ref(false);
const form = reactive<FormState>(blankForm());
const editingSnapshot = ref<AdminUser | null>(null);
const saving = ref(false);
const formError = ref('');
const formNote = ref('');
const removeNric = ref(false);
const confirmDeactivate = ref(false);
const confirmMfa = ref(false);
const actionBusy = ref(false);

const isEditing = computed(() => editingSnapshot.value !== null);

function openCreate(): void {
  Object.assign(form, blankForm());
  editingSnapshot.value = null;
  formError.value = '';
  formNote.value = '';
  removeNric.value = false;
  confirmDeactivate.value = false;
  confirmMfa.value = false;
  formOpen.value = true;
}

function openEdit(user: AdminUser): void {
  Object.assign(form, {
    username: user.username,
    full_name: user.full_name,
    email: user.email ?? '',
    phone: user.phone ?? '',
    position: user.position ?? '',
    employee_id: user.employee_id ?? '',
    user_code: user.user_code ?? '',
    nric: '',
    role_codes: sortRoles(user.roles) as RoleCode[],
    branch_ids: user.branches.map((branch) => branch.id),
    department_ids: user.departments.map((department) => department.id),
  });
  editingSnapshot.value = user;
  formError.value = '';
  formNote.value = '';
  removeNric.value = false;
  confirmDeactivate.value = false;
  confirmMfa.value = false;
  formOpen.value = true;
}

function closeForm(): void {
  if (saving.value || actionBusy.value) return;
  formOpen.value = false;
}

const BRANCH_SCOPED: readonly RoleCode[] = ['branchclerk', 'branchmanager'];

function validate(): string | null {
  if (form.username.trim().length < 3) return 'Username needs at least three characters.';
  if (!/^[A-Za-z0-9._-]+$/.test(form.username.trim())) {
    return 'Username may use letters, numbers, dots, underscores or hyphens.';
  }
  if (form.full_name.trim().length < 2) return 'Full name is required.';
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim())) return 'A valid email address is required.';
  if (form.role_codes.length === 0) return 'Choose at least one role.';
  if (form.role_codes.some((code) => BRANCH_SCOPED.includes(code)) && form.branch_ids.length === 0) {
    return 'Branch Clerk and Branch Manager need at least one branch.';
  }
  return null;
}

async function refresh(): Promise<void> {
  await queryClient.invalidateQueries({ queryKey: ['admin', 'users'] });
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
    if (editingSnapshot.value === null) {
      const result = await createAdminUser({
        username: form.username.trim(),
        full_name: form.full_name.trim(),
        email: form.email.trim(),
        phone: form.phone.trim(),
        position: form.position.trim(),
        employee_id: form.employee_id.trim(),
        user_code: form.user_code.trim(),
        ...(form.nric.trim() ? { nric: form.nric.trim() } : {}),
        role_codes: [...form.role_codes],
        branch_ids: [...form.branch_ids],
        department_ids: [...form.department_ids],
      });

      page.value = 1;
      await refresh();
      formOpen.value = false;

      if (result.meta.invitation_sent) {
        showBanner(`User “${form.username.trim()}” created and the invitation was sent.`);
      } else {
        showBanner(
          `User “${form.username.trim()}” created, but the invitation email could not be sent. Open the user and use “Send reset link”.`,
          'warning',
        );
      }
      return;
    }

    const patch: AdminUserUpdate = {
      username: form.username.trim(),
      full_name: form.full_name.trim(),
      email: form.email.trim(),
      phone: form.phone.trim(),
      position: form.position.trim(),
      employee_id: form.employee_id.trim(),
      user_code: form.user_code.trim(),
      role_codes: [...form.role_codes],
      branch_ids: [...form.branch_ids],
      department_ids: [...form.department_ids],
    };
    if (removeNric.value) patch.nric = '';
    else if (form.nric.trim()) patch.nric = form.nric.trim();

    await updateAdminUser(editingSnapshot.value.id, patch);
    await refresh();
    formOpen.value = false;
    showBanner(`User “${form.username.trim()}” updated.`);
  } catch (value) {
    formError.value = messageOf(value);
  } finally {
    saving.value = false;
  }
}

async function sendReset(): Promise<void> {
  const user = editingSnapshot.value;
  if (!user) return;

  actionBusy.value = true;
  formError.value = '';
  formNote.value = '';
  try {
    const result = await sendAdminUserReset(user.id);
    formNote.value = result.sent
      ? 'Reset link sent to the user.'
      : 'The reset link could not be emailed. Check the mail transport.';
  } catch (value) {
    formError.value = messageOf(value);
  } finally {
    actionBusy.value = false;
  }
}

async function toggleStatus(): Promise<void> {
  const user = editingSnapshot.value;
  if (!user) return;

  actionBusy.value = true;
  formError.value = '';
  try {
    const updated = await setAdminUserStatus(user.id, !user.is_active);
    editingSnapshot.value = updated;
    confirmDeactivate.value = false;
    await refresh();
    formOpen.value = false;
    showBanner(
      updated.is_active
        ? `User “${updated.username}” reactivated.`
        : `User “${updated.username}” deactivated; their sessions were revoked.`,
    );
  } catch (value) {
    formError.value = messageOf(value);
  } finally {
    actionBusy.value = false;
  }
}

async function resetMfa(): Promise<void> {
  const user = editingSnapshot.value;
  if (!user) return;

  actionBusy.value = true;
  formError.value = '';
  formNote.value = '';
  try {
    await resetAdminUserMfa(user.id);
    editingSnapshot.value = { ...user, mfa_enabled: false };
    confirmMfa.value = false;
    formNote.value = 'Two-factor authentication reset. The user must enrol again, and their sessions were revoked.';
    await refresh();
  } catch (value) {
    formError.value = messageOf(value);
  } finally {
    actionBusy.value = false;
  }
}
</script>

<template>
  <AdminPageHeader
    title="Users & access"
    lede="Accounts, the roles they carry and the branches and departments they can reach. Creating a user sends an invite; no password is ever set here."
  >
    <template #actions>
      <button class="btn btn-primary" type="button" @click="openCreate">Create user</button>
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
        <span class="visually-hidden">Search username, name or email</span>
        <input
          v-model="searchInput"
          class="input admin-search"
          type="search"
          placeholder="Username, name or email"
          autocomplete="off"
        />
      </label>

      <select v-model="roleFilter" class="input admin-select" aria-label="Filter by role">
        <option value="">All roles</option>
        <option v-for="role in roleOptions" :key="role.code" :value="role.code">{{ role.name_en }}</option>
      </select>

      <select v-model="branchFilter" class="input admin-select" aria-label="Filter by branch">
        <option value="">All branches</option>
        <option v-for="branch in branches" :key="branch.id" :value="branch.id">
          {{ branch.code }} - {{ branch.name }}
        </option>
      </select>

      <select v-model="departmentFilter" class="input admin-select" aria-label="Filter by department">
        <option value="">All departments</option>
        <option v-for="department in departments" :key="department.id" :value="department.id">
          {{ department.name }}
        </option>
      </select>

      <select v-model="statusFilter" class="input admin-select" aria-label="Filter by status">
        <option value="all">All statuses</option>
        <option value="true">Active</option>
        <option value="false">Inactive</option>
      </select>

      <select v-model="sort" class="input admin-select" aria-label="Sort users">
        <option v-for="choice in SORT_CHOICES" :key="choice.value" :value="choice.value">{{ choice.label }}</option>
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
      title="Directory"
      subtitle="Select a row to edit the account, its roles and its scope."
      icon="users"
      tone="violet"
      flush
    >
      <template #badge>
        <span class="admin-chip">{{ isPending ? 'Loading…' : formatQuantity(total) + ' accounts' }}</span>
      </template>

      <div class="admin-table-wrap" :class="{ 'is-busy': isFetching }">
        <table class="admin-table">
          <colgroup>
            <col style="width: 22%" />
            <col style="width: 22%" />
            <col style="width: 18%" />
            <col style="width: 18%" />
            <col style="width: 10%" />
            <col style="width: 10%" />
          </colgroup>
          <caption class="visually-hidden">
            Users. Sortable columns; the current sort is
            {{
              sortState.key
            }},
            {{
              sortState.descending ? 'descending' : 'ascending'
            }}.
          </caption>
          <thead>
            <tr>
              <th scope="col" :aria-sort="ariaSort('username')">
                <button
                  class="admin-sort"
                  :class="{ 'is-active': isSorted('username') }"
                  type="button"
                  @click="sortBy('username')"
                >
                  User
                  <svg class="admin-sort-caret" viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>
                </button>
              </th>
              <th scope="col" :aria-sort="ariaSort('email')">
                <button
                  class="admin-sort"
                  :class="{ 'is-active': isSorted('email') }"
                  type="button"
                  @click="sortBy('email')"
                >
                  Email
                  <svg class="admin-sort-caret" viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>
                </button>
              </th>
              <th scope="col">Roles</th>
              <th scope="col">Scope</th>
              <th scope="col" :aria-sort="ariaSort('active')">
                <button
                  class="admin-sort"
                  :class="{ 'is-active': isSorted('active') }"
                  type="button"
                  @click="sortBy('active')"
                >
                  Status
                  <svg class="admin-sort-caret" viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>
                </button>
              </th>
              <th scope="col" :aria-sort="ariaSort('last_seen')">
                <button
                  class="admin-sort"
                  :class="{ 'is-active': isSorted('last_seen') }"
                  type="button"
                  @click="sortBy('last_seen')"
                >
                  Last seen
                  <svg class="admin-sort-caret" viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>
                </button>
              </th>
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
                No users match these filters.
                <button
                  v-if="
                    search || roleFilter || branchFilter !== '' || departmentFilter !== '' || statusFilter !== 'all'
                  "
                  class="btn-link"
                  type="button"
                  @click="
                    searchInput = '';
                    search = '';
                    roleFilter = '';
                    branchFilter = '';
                    departmentFilter = '';
                    statusFilter = 'all';
                  "
                >
                  Clear filters
                </button>
              </td>
            </tr>
          </tbody>

          <tbody v-else>
            <tr
              v-for="user in rows"
              :key="user.id"
              tabindex="0"
              @click="openEdit(user)"
              @keydown.enter="openEdit(user)"
            >
              <td data-label="User">
                <div class="cell-strong">{{ user.username }}</div>
                <div class="cell-sub">{{ user.full_name }}</div>
              </td>
              <td data-label="Email">{{ user.email ?? '—' }}</td>
              <td data-label="Roles">
                <div class="admin-chip-row">
                  <span v-for="role in sortRoles(user.roles)" :key="role" class="admin-chip">{{
                    roleLabel(role)
                  }}</span>
                </div>
              </td>
              <td data-label="Scope">
                <div v-if="user.branches.length" class="cell-sub">
                  {{ user.branches.map((branch) => branch.name).join(' · ') }}
                </div>
                <div v-if="user.departments.length" class="cell-sub">
                  {{ user.departments.map((department) => department.name).join(' · ') }}
                </div>
                <span v-if="!user.branches.length && !user.departments.length">—</span>
              </td>
              <td data-label="Status">
                <span class="admin-status" :class="user.is_active ? 'is-active' : 'is-inactive'">
                  <span class="dot"></span>{{ user.is_active ? 'Active' : 'Inactive' }}
                </span>
                <div v-if="user.mfa_enabled" class="cell-sub">MFA on</div>
              </td>
              <td data-label="Last seen">{{ user.last_seen_at ? formatTimestamp(user.last_seen_at) : 'Never' }}</td>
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
    v-if="formOpen"
    :title="isEditing ? 'Edit user' : 'Create user'"
    :subtitle="
      isEditing
        ? 'Role, scope or status changes revoke the user’s sessions.'
        : 'The account is invited by email; no password is set here.'
    "
    :tone="isEditing ? 'warning' : 'info'"
    wide
    @close="closeForm"
  >
    <section class="admin-form-section" :class="isEditing ? 'tone-amber' : 'tone-blue'">
      <header class="admin-form-section-head">
        <h3>Account details</h3>
        <span class="form-note">NRIC is write-only</span>
      </header>
      <div class="admin-form-section-body">
        <div class="admin-form-grid">
          <label class="field">
            <span class="field-label">Username</span>
            <input v-model="form.username" class="input" type="text" autocomplete="off" />
          </label>
          <label class="field">
            <span class="field-label">Full name</span>
            <input v-model="form.full_name" class="input" type="text" autocomplete="off" />
          </label>
          <label class="field">
            <span class="field-label">Email</span>
            <input v-model="form.email" class="input" type="email" autocomplete="off" />
          </label>
          <label class="field">
            <span class="field-label">Phone</span>
            <input v-model="form.phone" class="input" type="text" autocomplete="off" />
          </label>
          <label class="field">
            <span class="field-label">Position</span>
            <input v-model="form.position" class="input" type="text" autocomplete="off" />
          </label>
          <label class="field">
            <span class="field-label">Employee ID</span>
            <input v-model="form.employee_id" class="input" type="text" autocomplete="off" />
          </label>
          <label class="field">
            <span class="field-label">User code</span>
            <input v-model="form.user_code" class="input" type="text" autocomplete="off" />
          </label>
          <label class="field">
            <span class="field-label">{{ isEditing ? 'Replace NRIC' : 'NRIC' }}</span>
            <input v-model="form.nric" class="input" type="text" autocomplete="off" />
            <span class="field-hint">
              Write-only and sealed at rest.
              {{ isEditing && editingSnapshot?.nric_on_file ? 'A value is on file.' : 'Never displayed.' }}
            </span>
          </label>
          <label v-if="isEditing && editingSnapshot?.nric_on_file" class="admin-pick span-2">
            <input v-model="removeNric" type="checkbox" />
            <span>Remove the stored NRIC{{ removeNric ? ' when this form is saved' : '' }}</span>
          </label>
        </div>
      </div>
    </section>

    <section class="admin-form-section" :class="isEditing ? 'tone-amber' : 'tone-blue'">
      <header class="admin-form-section-head">
        <h3>Roles &amp; scope</h3>
        <span class="form-note">Branch-scoped roles need a branch</span>
      </header>
      <div class="admin-form-section-body">
        <fieldset class="admin-fieldset">
          <legend>Roles</legend>
          <div class="admin-pick-list">
            <label v-for="role in roleOptions" :key="role.code" class="admin-pick">
              <input v-model="form.role_codes" type="checkbox" :value="role.code" />
              <span>{{ role.name_en }}</span>
            </label>
            <p v-if="roleOptions.length === 0" class="form-note">No roles available.</p>
            <p class="form-note">
              Manager and Clerk are tenant-wide. To let them act as the HQ branch manager or clerk, also tick Branch
              Manager or Branch Clerk and select that branch below. If HQ moves, change the branch selection only.
            </p>
          </div>
        </fieldset>

        <div class="admin-form-grid">
          <fieldset class="admin-fieldset">
            <legend>Branches</legend>
            <div class="admin-pick-list">
              <label
                v-for="branch in branches"
                :key="branch.id"
                class="admin-pick"
                :class="{ 'is-disabled': !branch.is_active && !form.branch_ids.includes(branch.id) }"
              >
                <input
                  v-model="form.branch_ids"
                  type="checkbox"
                  :value="branch.id"
                  :disabled="!branch.is_active && !form.branch_ids.includes(branch.id)"
                />
                <span>{{ branch.name }} <span v-if="!branch.is_active" class="cell-sub">(inactive)</span></span>
              </label>
            </div>
          </fieldset>

          <fieldset class="admin-fieldset">
            <legend>Departments</legend>
            <div class="admin-pick-list">
              <label
                v-for="department in departments"
                :key="department.id"
                class="admin-pick"
                :class="{ 'is-disabled': !department.is_active && !form.department_ids.includes(department.id) }"
              >
                <input
                  v-model="form.department_ids"
                  type="checkbox"
                  :value="department.id"
                  :disabled="!department.is_active && !form.department_ids.includes(department.id)"
                />
                <span>{{ department.name }} <span v-if="!department.is_active" class="cell-sub">(inactive)</span></span>
              </label>
            </div>
          </fieldset>
        </div>
      </div>
    </section>

    <p v-if="!isEditing" class="form-note">
      The account is created without a password. The invitation email contains a single-use link that lets the user set
      their own.
    </p>

    <p v-if="formError" class="form-error" role="alert">{{ formError }}</p>
    <p v-if="formNote" class="admin-banner is-success" role="status">{{ formNote }}</p>

    <div v-if="confirmDeactivate" class="admin-inline-danger">
      <span>Deactivate {{ editingSnapshot?.username }}? Every session is revoked immediately.</span>
      <div class="confirm-actions">
        <button class="btn btn-secondary btn-xs" type="button" @click="confirmDeactivate = false">Keep active</button>
        <button class="btn btn-danger btn-xs" type="button" :disabled="actionBusy" @click="toggleStatus">
          {{ actionBusy ? 'Deactivating…' : 'Deactivate' }}
        </button>
      </div>
    </div>

    <div v-if="confirmMfa" class="admin-inline-danger">
      <span
        >Reset two-factor for {{ editingSnapshot?.username }}? Existing codes stop working and sessions are
        revoked.</span
      >
      <div class="confirm-actions">
        <button class="btn btn-secondary btn-xs" type="button" @click="confirmMfa = false">Cancel</button>
        <button class="btn btn-danger btn-xs" type="button" :disabled="actionBusy" @click="resetMfa">
          {{ actionBusy ? 'Resetting…' : 'Reset MFA' }}
        </button>
      </div>
    </div>

    <template #footer>
      <div class="admin-dialog-actions">
        <template v-if="isEditing">
          <button class="btn btn-secondary btn-sm" type="button" :disabled="actionBusy || saving" @click="sendReset">
            Send reset link
          </button>
          <button
            v-if="isSuper && editingSnapshot?.mfa_enabled"
            class="btn btn-secondary btn-sm"
            type="button"
            :disabled="actionBusy || saving"
            @click="confirmMfa = true"
          >
            Reset MFA
          </button>
          <button
            v-if="editingSnapshot?.is_active"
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
      <button class="btn btn-secondary" type="button" :disabled="saving" @click="closeForm">Cancel</button>
      <button class="btn btn-primary" type="button" :disabled="saving || actionBusy" @click="submit">
        {{ saving ? 'Saving…' : isEditing ? 'Save changes' : 'Create user' }}
      </button>
    </template>
  </AppDialog>
</template>

<style scoped>
.admin-dialog-actions {
  flex: 1;
}

.confirm-actions {
  display: flex;
  gap: var(--space-6);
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

@media (max-width: 560px) {
  .admin-dialog-actions {
    flex-basis: 100%;
  }
}
</style>
