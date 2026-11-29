<script setup lang="ts">
import { ref } from 'vue';

import { purgeClaimHistory } from '../../api/claims';
import { ApiError } from '../../api/client';
import AdminPageHeader from '../../components/AdminPageHeader.vue';
import AdminSettingsGroup from '../../components/AdminSettingsGroup.vue';
import { currentClaimMonth } from '../../lib/claims';

function monthsBefore(month: string, count: number): string {
  const date = new Date(`${month}-01T00:00:00.000Z`);
  date.setUTCMonth(date.getUTCMonth() - count);
  return date.toISOString().slice(0, 7);
}

const historyBefore = ref(monthsBefore(currentClaimMonth(), 4));
const historyConfirm = ref('');
const purging = ref(false);
const historyMessage = ref<string | null>(null);
const historyError = ref<string | null>(null);

async function purgeHistory(): Promise<void> {
  if (historyConfirm.value.trim() !== 'DELETE') {
    historyError.value = 'Type DELETE to confirm the history purge.';
    return;
  }
  purging.value = true;
  historyMessage.value = null;
  historyError.value = null;
  try {
    const result = await purgeClaimHistory(historyBefore.value, 'DELETE');
    historyMessage.value = `Deleted ${String(result.groups)} claim group(s) before ${result.before}.`;
    historyConfirm.value = '';
  } catch (caught) {
    historyError.value =
      caught instanceof ApiError || caught instanceof Error ? caught.message : 'Could not purge the claim history.';
  } finally {
    purging.value = false;
  }
}
</script>

<template>
  <AdminPageHeader
    title="Claim settings"
    lede="The monthly claim calendar, the Section A minimum and the admin-only repair action. Forward days are calculated from the lock and review days."
  />

  <div class="admin-stack">
    <AdminSettingsGroup
      group="claims"
      title="Review windows"
      subtitle="Adjusters lock on day 6, the manager gets the review days, then the payroll clerk gets the payroll review days. The forward days are derived automatically."
      icon="receipt"
      tone="violet"
    />

    <div class="admin-note">
      <p>
        <strong>Derived days:</strong> Manager forward = adjuster lock day + manager review days (6 + 3 = 9). Payroll
        forward = manager forward + payroll review days (9 + 4 = 13). Changing a review duration moves the later
        deadline automatically; there is no separate forward-day field to drift.
      </p>
      <p>
        <strong>Create missing group</strong> is an admin-only repair action. Enable it only when the automatic forecast
        missed a group; normal production does not need it.
      </p>
    </div>

    <div class="admin-note admin-danger">
      <h2>Claims history</h2>
      <p>
        Keep the current month, the active month and the prior three months (for example July to November 2026).
        Deleting older groups permanently removes their lines, events, notes, receipts and attachment rows. Stored
        document files remain on disk.
      </p>
      <div class="history-controls">
        <label class="history-field">
          <span>Delete groups before</span>
          <input v-model="historyBefore" type="month" />
        </label>
        <label class="history-field">
          <span>Type DELETE to confirm</span>
          <input v-model="historyConfirm" placeholder="DELETE" autocomplete="off" />
        </label>
        <button class="btn danger" type="button" :disabled="purging" @click="purgeHistory">
          {{ purging ? 'Deleting…' : 'Delete history' }}
        </button>
      </div>
      <p v-if="historyMessage" class="history-message" role="status">{{ historyMessage }}</p>
      <p v-if="historyError" class="history-error" role="alert">{{ historyError }}</p>
    </div>
  </div>
</template>

<style scoped>
.admin-note {
  display: grid;
  gap: 8px;
  padding: 14px 16px;
  border: 1px solid var(--color-hairline);
  border-radius: var(--radius-card);
  background: var(--color-mist-panel);
  color: var(--color-graphite);
  font-size: var(--text-date);
  line-height: 1.55;
}

.admin-note p {
  margin: 0;
}

.admin-note strong {
  color: var(--color-ink);
}

.admin-danger {
  border-color: var(--color-danger);
  background: var(--color-danger-wash);
}

.admin-danger h2 {
  margin: 0;
  color: var(--color-danger-strong);
  font-size: 14px;
}

.history-controls {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-end;
  gap: 10px;
}

.history-field {
  display: grid;
  gap: 4px;
  color: var(--color-graphite);
  font-size: 10px;
  font-weight: var(--weight-medium);
  letter-spacing: 0.04em;
  text-transform: uppercase;
}

.history-field input {
  height: 32px;
  padding: 0 8px;
  border: 1px solid var(--color-hairline);
  border-radius: var(--radius-inner);
  background: var(--color-paper);
  color: var(--color-ink);
  font: inherit;
  font-size: var(--text-date);
  text-transform: none;
}

.btn.danger {
  background: var(--color-danger-strong);
  color: var(--color-paper);
}

.history-message {
  color: var(--color-success);
}

.history-error {
  color: var(--color-danger-strong);
}
</style>
