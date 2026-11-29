<script setup lang="ts">
import { useQuery, useQueryClient } from '@tanstack/vue-query';
import { computed, ref, watch } from 'vue';
import { useRouter } from 'vue-router';

import { listNotifications, markAllNotificationsRead, markNotificationRead } from '../api/notifications';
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
  queryFn: () => listNotifications(15),
  enabled: computed(() => auth.isAuthenticated),
  refetchInterval: 60_000,
});

const notifications = computed(() => query.data.value?.data ?? []);
const unread = computed(() => query.data.value?.unread ?? 0);

type NotificationPayload = {
  group_id?: number;
  casefile_id?: number;
  reference_no?: string;
  body?: string;
  month?: string;
  phase?: string;
  state?: string;
  count?: number;
  date?: string;
  remaining?: number;
};

function payload(notification: Notification): NotificationPayload {
  return (notification.payload ?? {}) as NotificationPayload;
}

function title(notification: Notification): string {
  switch (notification.template_code) {
    case 'CLAIM_MESSAGE':
      return 'Claim correction message';
    case 'CASEFILE_ASSIGNED':
      return 'Casefile assigned to you';
    case 'CASEFILE_BRANCH_ASSIGNED':
      return 'Casefile assigned to your branch';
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

/** Show the panel once per browser session when the feed has anything in it, then leave the badge in charge. */
function announceOnce(): void {
  if (announcedThisMount || !query.isSuccess.value || notifications.value.length === 0) return;
  const userId = auth.user?.id;
  if (userId === undefined) return;

  announcedThisMount = true;
  const key = `aasb.bell.announced.${String(userId)}`;
  try {
    if (sessionStorage.getItem(key)) return;
    sessionStorage.setItem(key, '1');
  } catch {
    // Storage can be disabled; opening once per mount is still better than reopening on every route change.
  }
  if (bell.value) bell.value.open = true;
}

watch([notifications, () => query.isSuccess.value], announceOnce, { immediate: true, flush: 'post' });

async function refresh(): Promise<void> {
  await queryClient.invalidateQueries({ queryKey: ['notifications'] });
}

function markRead(notification: Notification): void {
  if (notification.read_at) return;
  void markNotificationRead(notification.id).then(refresh);
}

function openNotification(notification: Notification): void {
  markRead(notification);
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
        <button v-if="unread > 0" class="mark-all" type="button" @click="readAll">Mark all read</button>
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
  font-weight: var(--weight-medium);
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
