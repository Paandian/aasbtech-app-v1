<script setup lang="ts">
import { useQuery, useQueryClient } from '@tanstack/vue-query';
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useRouter } from 'vue-router';

import {
  deleteNotification,
  deleteNotifications,
  listNotifications,
  markAllNotificationsRead,
  markNotificationRead,
} from '../api/notifications';
import AppDialog from './AppDialog.vue';
import { useDismissableDetails } from '../composables/useDismissableDetails';
import { formatTimestamp } from '../lib/format';
import { useAuthStore } from '../stores/auth';

import type { Notification } from '@aasb/contracts';

const auth = useAuthStore();
const queryClient = useQueryClient();
const router = useRouter();
const bell = ref<HTMLDetailsElement | null>(null);

useDismissableDetails(bell);

const query = useQuery({
  queryKey: computed(() => ['notifications', auth.user?.id ?? 0]),
  queryFn: () => listNotifications(50),
  enabled: computed(() => auth.isAuthenticated),
  refetchInterval: 60_000,
});

const notifications = computed(() => query.data.value?.data ?? []);
const unread = computed(() => query.data.value?.unread ?? 0);
const dialogOpen = ref(false);
const selected = ref<Set<number>>(new Set());
const deleting = ref(false);
const allSelected = computed(
  () =>
    notifications.value.length > 0 && notifications.value.every((notification) => selected.value.has(notification.id)),
);
/** Unread first; the sort is stable, so each group keeps the newest-first order from the API. */
const orderedNotifications = computed(() =>
  [...notifications.value].sort((a, b) => Number(a.read_at !== null) - Number(b.read_at !== null)),
);

type NotificationPayload = {
  group_id?: number;
  casefile_id?: number;
  reference_no?: string;
  body?: string;
  month?: string;
  phase?: string;
  state?: string;
  action?: string;
  event?: string;
  count?: number;
  date?: string;
  remaining?: number;
};

function payload(notification: Notification): NotificationPayload {
  return (notification.payload ?? {}) as NotificationPayload;
}

const STAGE_TITLES: Record<string, string> = {
  ACCEPT_ASSIGNMENT: 'Adjuster accepted the file',
  COMPLETE_INVESTIGATION: 'Investigation completed',
  ACCEPT_EDITING: 'Editor accepted the file',
  COMPLETE_EDITING: 'Editing completed',
  APPROVE_REPORT: 'Report approved',
  HOLD_APPROVAL: 'Approval placed on hold',
  REINVESTIGATE: 'Returned for reinvestigation',
  REEDIT: 'Returned for re-editing',
  ACCEPT_FORMATTING: 'Clerk accepted the file',
  COMPLETE_FORMATTING: 'Formatting completed',
  INVOICE: 'File invoiced',
  DISPATCH: 'File dispatched',
  CONFIRM_DISPATCH: 'Dispatch confirmed',
  CLOSE: 'File closed',
};

function title(notification: Notification): string {
  switch (notification.template_code) {
    case 'CLAIM_MESSAGE':
      return 'Claim correction message';
    case 'CASEFILE_ASSIGNED':
      return 'Casefile assigned to you';
    case 'CASEFILE_BRANCH_ASSIGNED':
      return 'Casefile assigned to your branch';
    case 'CASEFILE_STAGE_CHANGED':
      return STAGE_TITLES[payload(notification).action ?? ''] ?? 'Casefile stage updated';
    case 'TAT_OVERDUE_DIGEST':
      return 'Overdue files digest';
    default:
      return notification.template_code
        .replaceAll('_', ' ')
        .toLowerCase()
        .replace(/^./, (letter) => letter.toUpperCase());
  }
}

function description(notification: Notification): string {
  const value = payload(notification);
  if (notification.template_code === 'TAT_OVERDUE_DIGEST') {
    const count = value.count ?? 0;
    const remaining = value.remaining ?? 0;
    const suffix = remaining > 0 ? ` (+${String(remaining)} more)` : '';
    return `${String(count)} overdue file${count === 1 ? '' : 's'} as at ${value.date ?? 'today'}${suffix}`;
  }
  if (value.body) return value.body;
  if (value.reference_no) {
    if (notification.template_code === 'CASEFILE_BRANCH_ASSIGNED') {
      return `${value.reference_no} · Awaiting branch acceptance`;
    }
    const stage = [value.phase, value.state].filter(Boolean).join(' · ');
    return stage ? `${value.reference_no} · ${stage}` : value.reference_no;
  }
  return '';
}

let announcedThisMount = false;

/** On login, show a real dialog once per browser session when there are unread notifications. */
function announceOnce(): void {
  if (announcedThisMount || !query.isSuccess.value || unread.value === 0) return;
  const userId = auth.user?.id;
  if (userId === undefined) return;

  // Welcome owns the first login overlay when it has TAT attention; wait for its close event.
  try {
    if (sessionStorage.getItem(`aasb.tat.pending.${String(userId)}`) === '1') return;
  } catch {
    // Storage can be disabled; open normally.
  }

  announcedThisMount = true;
  const key = `aasb.bell.announced.${String(userId)}`;
  try {
    if (sessionStorage.getItem(key)) return;
    sessionStorage.setItem(key, '1');
  } catch {
    // Storage can be disabled; opening once per mount is still better than reopening on every route change.
  }
  dialogOpen.value = true;
  if (bell.value) bell.value.open = false;
}

function onTatDialogClosed(): void {
  announceOnce();
}

onMounted(() => window.addEventListener('aasb:tat-dialog-closed', onTatDialogClosed));
onBeforeUnmount(() => window.removeEventListener('aasb:tat-dialog-closed', onTatDialogClosed));

watch([notifications, unread, () => query.isSuccess.value], announceOnce, { immediate: true, flush: 'post' });

async function refresh(): Promise<void> {
  await queryClient.invalidateQueries({ queryKey: ['notifications'] });
}

function markRead(notification: Notification): void {
  if (notification.read_at) return;
  void markNotificationRead(notification.id).then(refresh);
}

function toggleSelection(id: number): void {
  const next = new Set(selected.value);
  if (next.has(id)) next.delete(id);
  else next.add(id);
  selected.value = next;
}

function toggleAll(): void {
  selected.value = allSelected.value ? new Set() : new Set(notifications.value.map((notification) => notification.id));
}

async function deleteSelected(): Promise<void> {
  if (selected.value.size === 0 || deleting.value) return;
  deleting.value = true;
  try {
    await deleteNotifications([...selected.value]);
    selected.value = new Set();
    await refresh();
  } finally {
    deleting.value = false;
  }
}

async function deleteOne(notification: Notification): Promise<void> {
  const next = new Set(selected.value);
  next.delete(notification.id);
  selected.value = next;
  await deleteNotification(notification.id);
  await refresh();
}

function viewAll(): void {
  if (bell.value) bell.value.open = false;
  dialogOpen.value = true;
}

function openNotification(notification: Notification): void {
  markRead(notification);
  dialogOpen.value = false;
  const value = payload(notification);
  if (notification.template_code === 'TAT_OVERDUE_DIGEST') {
    if (bell.value) bell.value.open = false;
    void router.push({ name: 'casefiles' });
    return;
  }
  if (value.group_id !== undefined) {
    if (bell.value) bell.value.open = false;
    void router.push({ name: 'claim', params: { id: String(value.group_id) } });
    return;
  }
  if (value.casefile_id !== undefined) {
    if (bell.value) bell.value.open = false;
    void router.push({ name: 'casefile', params: { id: String(value.casefile_id) } });
  }
}

async function readAll(): Promise<void> {
  await markAllNotificationsRead();
  await refresh();
}
</script>

<template>
  <details ref="bell" class="bell">
    <summary class="bell-button" :aria-label="unread > 0 ? `Notifications, ${String(unread)} unread` : 'Notifications'">
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d="M6 9a6 6 0 0 1 12 0v4l2 3H4l2-3V9Z" />
        <path d="M10 20h4" />
      </svg>
      <span v-if="unread > 0" class="bell-badge">{{ unread > 9 ? '9+' : unread }}</span>
    </summary>

    <div class="bell-panel">
      <header class="bell-head">
        <strong>Notifications</strong>
        <div class="bell-head-actions">
          <button class="mark-all" type="button" @click="viewAll">View all</button>
          <button v-if="unread > 0" class="mark-all" type="button" @click="readAll">Mark all read</button>
        </div>
      </header>

      <p v-if="notifications.length === 0" class="bell-empty">No notifications yet.</p>
      <ul v-else class="bell-list">
        <li v-for="notification in notifications" :key="notification.id">
          <button
            class="bell-item"
            :class="{ 'is-unread': notification.read_at === null }"
            type="button"
            @click="openNotification(notification)"
          >
            <span class="bell-dot" :class="{ 'is-unread': notification.read_at === null }" aria-hidden="true" />
            <span class="bell-copy">
              <span class="bell-title">{{ title(notification) }}</span>
              <span v-if="description(notification)" class="bell-body">{{ description(notification) }}</span>
              <span class="bell-time">
                {{ payload(notification).month ? `${payload(notification).month} · ` : ''
                }}{{ formatTimestamp(notification.created_at) }}
              </span>
            </span>
          </button>
        </li>
      </ul>
    </div>
  </details>

  <AppDialog
    v-if="dialogOpen"
    title="Notifications"
    subtitle="Casefile activity, claim messages and scheduled digests."
    wide
    @close="dialogOpen = false"
  >
    <div class="notif-toolbar">
      <label class="notif-select-all">
        <input type="checkbox" :checked="allSelected" @change="toggleAll" />
        Select all
      </label>
      <div class="notif-actions">
        <button v-if="unread > 0" class="btn btn-secondary btn-sm" type="button" @click="readAll">Mark all read</button>
        <button
          class="btn btn-secondary btn-sm"
          type="button"
          :disabled="selected.size === 0 || deleting"
          @click="deleteSelected"
        >
          {{ deleting ? 'Deleting…' : `Delete selected (${selected.size})` }}
        </button>
      </div>
    </div>

    <p v-if="notifications.length === 0" class="empty">No notifications.</p>
    <ul v-else class="notif-list">
      <li
        v-for="notification in orderedNotifications"
        :key="notification.id"
        :class="{ 'is-unread': notification.read_at === null, 'is-selected': selected.has(notification.id) }"
      >
        <input
          type="checkbox"
          :checked="selected.has(notification.id)"
          :aria-label="`Select ${title(notification)}`"
          @change="toggleSelection(notification.id)"
        />
        <button class="notif-row" type="button" @click="openNotification(notification)">
          <span class="notif-copy">
            <span class="notif-title" :class="{ 'is-unread': notification.read_at === null }">
              {{ title(notification) }}
            </span>
            <span v-if="description(notification)" class="notif-body">{{ description(notification) }}</span>
            <span class="notif-time">
              {{ payload(notification).month ? `${payload(notification).month} · ` : ''
              }}{{ formatTimestamp(notification.created_at) }}
            </span>
          </span>
        </button>
        <button
          class="notif-delete"
          type="button"
          :aria-label="`Delete ${title(notification)}`"
          @click="deleteOne(notification)"
        >
          ×
        </button>
      </li>
    </ul>

    <template #footer>
      <button class="btn btn-secondary" type="button" @click="dialogOpen = false">Close</button>
    </template>
  </AppDialog>
</template>

<style scoped>
.bell {
  position: relative;
}

.bell-button {
  position: relative;
  display: inline-grid;
  width: 30px;
  height: 30px;
  place-items: center;
  border: 1px solid transparent;
  border-radius: var(--radius-nav);
  color: var(--color-primary);
  cursor: pointer;
  list-style: none;
}

.bell-button::-webkit-details-marker {
  display: none;
}

.bell-button:hover,
.bell[open] .bell-button {
  border-color: var(--color-hairline);
  background: var(--color-info-wash);
  color: var(--color-primary-hover);
}

.bell-button svg {
  width: 17px;
  height: 17px;
  fill: none;
  stroke: currentColor;
  stroke-linecap: round;
  stroke-linejoin: round;
  stroke-width: 1.7;
}

.bell-badge {
  position: absolute;
  top: -3px;
  right: -3px;
  min-width: 15px;
  height: 15px;
  padding: 0 3px;
  border: 2px solid var(--color-paper);
  border-radius: var(--radius-pill);
  background: var(--color-danger-strong);
  color: var(--color-paper);
  font-size: 9px;
  font-weight: var(--weight-medium);
  line-height: 11px;
  text-align: center;
}

.bell-panel {
  position: absolute;
  z-index: 40;
  top: 38px;
  right: 0;
  width: min(360px, calc(100vw - 32px));
  max-height: 430px;
  overflow-y: auto;
  border: 1px solid var(--color-hairline);
  border-radius: var(--radius-card);
  background: var(--color-paper);
  box-shadow: var(--shadow-product-window);
}

.bell-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 12px 14px;
  border-bottom: 1px solid var(--color-hairline);
  background: var(--color-mist-panel);
  color: var(--color-ink);
  font-size: var(--text-date);
}

.bell-head-actions {
  display: flex;
  align-items: center;
  gap: 10px;
}

.mark-all {
  border: 0;
  background: transparent;
  color: var(--color-primary);
  font: inherit;
  font-size: 10px;
  font-weight: var(--weight-medium);
  cursor: pointer;
}

.bell-empty {
  margin: 0;
  padding: 22px 14px;
  color: var(--color-ash-gray);
  font-size: var(--text-date);
  text-align: center;
}

.bell-list {
  display: grid;
  margin: 0;
  padding: 0;
  list-style: none;
}

.bell-item {
  display: flex;
  width: 100%;
  gap: 9px;
  padding: 11px 14px;
  border: 0;
  border-bottom: 1px solid var(--color-hairline);
  background: transparent;
  color: inherit;
  font: inherit;
  text-align: left;
  cursor: pointer;
}

.bell-item:hover {
  background: var(--color-info-wash);
}

.bell-item:last-child {
  border-bottom: 0;
}

.bell-dot {
  width: 6px;
  height: 6px;
  flex: none;
  margin-top: 5px;
  border-radius: 50%;
  background: transparent;
}

.bell-dot.is-unread {
  background: var(--color-primary);
}

.bell-copy {
  display: grid;
  min-width: 0;
  gap: 2px;
}

.bell-title {
  color: var(--color-ink);
  font-size: var(--text-date);
  font-weight: 400;
}

.bell-item.is-unread .bell-title {
  font-weight: 700;
}

.bell-body {
  color: var(--color-graphite);
  font-size: 11px;
  line-height: 1.4;
  overflow: hidden;
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
}

.bell-time {
  color: var(--color-ash-gray);
  font-size: 10px;
}

.notif-toolbar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  margin-bottom: 10px;
}

.notif-select-all {
  display: flex;
  align-items: center;
  gap: 7px;
  color: var(--color-graphite);
  font-size: var(--text-date);
}

.notif-actions {
  display: flex;
  gap: 8px;
}

.notif-list {
  display: grid;
  max-height: 52vh;
  margin: 0;
  padding: 0;
  overflow-y: auto;
  border: 1px solid var(--color-hairline);
  border-radius: var(--radius-inner);
  list-style: none;
}

.notif-list li {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr) auto;
  align-items: start;
  gap: 10px;
  padding: 11px 12px;
  border-bottom: 1px solid var(--color-hairline);
}

.notif-list li:last-child {
  border-bottom: 0;
}

.notif-list li.is-unread {
  background: var(--color-info-wash);
}

.notif-list li.is-selected {
  outline: 1px solid var(--color-primary);
  outline-offset: -1px;
}

.notif-list input[type='checkbox'] {
  margin-top: 3px;
}

.notif-row {
  display: block;
  width: 100%;
  padding: 0;
  border: 0;
  background: transparent;
  color: inherit;
  font: inherit;
  text-align: left;
  cursor: pointer;
}

.notif-copy {
  display: grid;
  gap: 3px;
}

.notif-title {
  color: var(--color-ink);
  font-size: var(--text-date);
  font-weight: 400;
}

.notif-title.is-unread {
  font-weight: 700;
}

.notif-body {
  color: var(--color-graphite);
  font-size: 11px;
  line-height: 1.45;
}

.notif-time {
  color: var(--color-ash-gray);
  font-size: 10px;
}

.notif-delete {
  width: 24px;
  height: 24px;
  border: 0;
  border-radius: var(--radius-nav);
  background: transparent;
  color: var(--color-ash-gray);
  font-size: 17px;
  line-height: 1;
  cursor: pointer;
}

.notif-delete:hover {
  background: var(--color-danger-wash);
  color: var(--color-danger-strong);
}

@media (max-width: 760px) {
  .bell-panel {
    position: fixed;
    top: 104px;
    right: 12px;
    left: 12px;
    width: auto;
    max-height: calc(100vh - 120px);
  }
}
</style>
