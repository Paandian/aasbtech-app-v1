<script setup lang="ts">
import { useQuery, useQueryClient } from '@tanstack/vue-query';
import { computed, ref, watch } from 'vue';

import { listAdminSessions, revokeAdminSession } from '../../api/admin';
import AdminPageHeader from '../../components/AdminPageHeader.vue';
import AdminPanel from '../../components/AdminPanel.vue';
import AppDialog from '../../components/AppDialog.vue';
import { formatQuantity, formatTimestamp } from '../../lib/format';

import type { AdminSessionRow } from '@aasb/contracts';

const queryClient = useQueryClient();

const search = ref('');
const page = ref(1);
const pageSize = ref(25);
const banner = ref('');
const revoking = ref<AdminSessionRow | null>(null);
const revokeBusy = ref(false);
const revokeError = ref('');

watch(search, () => {
  page.value = 1;
});
watch(pageSize, () => {
  page.value = 1;
});

const filters = computed(() => ({
  page: page.value,
  page_size: pageSize.value,
  ...(search.value.trim() ? { q: search.value.trim() } : {}),
}));

const { data, isPending, isError, error, refetch, isFetching } = useQuery({
  queryKey: computed(() => ['admin', 'sessions', filters.value]),
  queryFn: () => listAdminSessions(filters.value),
});

const rows = computed(() => data.value?.data ?? []);
const total = computed(() => data.value?.meta.total ?? 0);
const totalPages = computed(() => Math.max(1, Math.ceil(total.value / pageSize.value)));
const showingFrom = computed(() => (total.value === 0 ? 0 : (page.value - 1) * pageSize.value + 1));
const showingTo = computed(() => Math.min(page.value * pageSize.value, total.value));

function goToPage(target: number): void {
  page.value = Math.min(Math.max(1, target), totalPages.value);
}

function openRevoke(row: AdminSessionRow): void {
  revoking.value = row;
  revokeError.value = '';
}

function closeRevoke(): void {
  if (revokeBusy.value) return;
  revoking.value = null;
}

async function confirmRevoke(): Promise<void> {
  const row = revoking.value;
  if (!row || revokeBusy.value) return;
  revokeBusy.value = true;
  revokeError.value = '';
  try {
    await Promise.all(row.family_ids.map((familyId) => revokeAdminSession(familyId)));
    revoking.value = null;
    banner.value = `${row.families === 1 ? 'Session' : `${String(row.families)} sessions`} for ${row.username} revoked. Their next refresh will require sign-in.`;
    await queryClient.invalidateQueries({ queryKey: ['admin', 'sessions'] });
  } catch (value) {
    revokeError.value = value instanceof Error ? value.message : 'Could not revoke the session.';
  } finally {
    revokeBusy.value = false;
  }
}
</script>

<template>
  <AdminPageHeader
    title="Active sessions"
    lede="Signed-in browser and device families. Revoking one ends that session on its next refresh; the user must sign in again."
  />

  <div class="admin-stack">
    <div v-if="banner" class="admin-banner is-success" role="status">
      <span>{{ banner }}</span>
      <button class="btn-link" type="button" @click="banner = ''">Dismiss</button>
    </div>

    <div v-if="isError" class="admin-state is-error" role="alert">
      <p>{{ error instanceof Error ? error.message : 'Could not load the sessions.' }}</p>
      <div>
        <button class="btn btn-secondary btn-sm" type="button" @click="refetch()">Try again</button>
      </div>
    </div>

    <AdminPanel
      v-else
      title="Sessions"
      subtitle="One row per user, device and address. Revoke a device that is no longer trusted."
      icon="monitor"
      tone="slate"
      flush
    >
      <template #badge>
        <span class="admin-chip">{{ isPending ? 'Loading…' : formatQuantity(total) + ' active' }}</span>
      </template>

      <div class="admin-toolbar is-inset">
        <label class="admin-search-wrap">
          <svg class="admin-search-icon" viewBox="0 0 24 24" aria-hidden="true">
            <circle cx="11" cy="11" r="6" />
            <path d="m16 16 5 5" />
          </svg>
          <span class="visually-hidden">Search username or full name</span>
          <input
            v-model.lazy="search"
            class="input admin-search"
            type="search"
            placeholder="Username or name"
            autocomplete="off"
          />
        </label>
      </div>

      <div class="admin-table-wrap" :class="{ 'is-busy': isFetching }">
        <table class="admin-table sessions-table">
          <colgroup>
            <col style="width: 17%" />
            <col style="width: 22%" />
            <col style="width: 8%" />
            <col style="width: 11%" />
            <col style="width: 11%" />
            <col style="width: 11%" />
            <col style="width: 8%" />
            <col style="width: 5%" />
            <col style="width: 7%" />
          </colgroup>
          <thead>
            <tr>
              <th scope="col">User</th>
              <th scope="col">Device</th>
              <th scope="col">IP</th>
              <th scope="col">Started</th>
              <th scope="col">Expires</th>
              <th scope="col">Last seen</th>
              <th scope="col">Sessions</th>
              <th scope="col">MFA</th>
              <th scope="col"></th>
            </tr>
          </thead>
          <tbody v-if="isPending">
            <tr v-for="index in 5" :key="index" aria-hidden="true">
              <td colspan="9"><span class="admin-skeleton" style="width: 70%"></span></td>
            </tr>
          </tbody>
          <tbody v-else-if="rows.length === 0">
            <tr>
              <td colspan="9" class="admin-empty">No active sessions match this search.</td>
            </tr>
          </tbody>
          <tbody v-else>
            <tr v-for="row in rows" :key="row.family_ids.join('-')">
              <td data-label="User">
                <div class="cell-strong">{{ row.username }}</div>
                <div class="cell-sub">
                  {{ row.full_name }}<template v-if="row.email"> - {{ row.email }}</template>
                </div>
              </td>
              <td data-label="Device" class="session-agent">{{ row.user_agent ?? 'Unknown device' }}</td>
              <td data-label="IP">
                <span class="mono">{{ row.ip ?? '—' }}</span>
              </td>
              <td data-label="Started">{{ formatTimestamp(row.created_at) }}</td>
              <td data-label="Expires">{{ formatTimestamp(row.expires_at) }}</td>
              <td data-label="Last seen">{{ row.last_seen_at ? formatTimestamp(row.last_seen_at) : 'Never' }}</td>
              <td data-label="Sessions">
                <span class="admin-chip">{{ row.families }}</span>
              </td>
              <td data-label="MFA">{{ row.mfa_enabled ? 'On' : 'Off' }}</td>
              <td data-label="Action">
                <button class="btn btn-danger btn-xs" type="button" @click="openRevoke(row)">
                  {{ row.families > 1 ? 'Revoke all' : 'Revoke' }}
                </button>
              </td>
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
    v-if="revoking"
    :title="revoking.families > 1 ? `Revoke ${String(revoking.families)} sessions` : 'Revoke session'"
    subtitle="The next refresh will require the user to sign in again."
    tone="danger"
    @close="closeRevoke"
  >
    <p>
      End
      <template v-if="revoking.families > 1">{{ revoking.families }} sessions</template>
      <template v-else>the session</template>
      for <strong>{{ revoking.username }}</strong> on
      <strong>{{ revoking.user_agent ?? 'unknown device' }}</strong> from {{ revoking.ip ?? 'an unknown address' }}?
    </p>
    <p class="form-note">
      If this is your own current session, this page will sign out on its next request. Reopen it and sign in again.
    </p>
    <p v-if="revokeError" class="form-error" role="alert">{{ revokeError }}</p>

    <template #footer>
      <button class="btn btn-secondary" type="button" :disabled="revokeBusy" @click="closeRevoke">Cancel</button>
      <button class="btn btn-danger" type="button" :disabled="revokeBusy" @click="confirmRevoke">
        {{
          revokeBusy
            ? 'Revoking.'
            : revoking.families > 1
              ? `Revoke ${String(revoking.families)} sessions`
              : 'Revoke session'
        }}
      </button>
    </template>
  </AppDialog>
</template>

<style scoped>
.sessions-table {
  min-width: 980px;
}

.session-agent {
  max-width: 280px;
  overflow-wrap: anywhere;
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

@media (max-width: 820px) {
  .sessions-table thead {
    display: none;
  }

  .sessions-table {
    min-width: 0;
  }
}
</style>
