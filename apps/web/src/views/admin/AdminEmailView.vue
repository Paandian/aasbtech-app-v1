<script setup lang="ts">
import { useQuery } from '@tanstack/vue-query';
import { computed, ref, watch } from 'vue';

import { getAdminEmail, sendAdminTestEmail } from '../../api/admin';
import AdminPageHeader from '../../components/AdminPageHeader.vue';
import AdminPanel from '../../components/AdminPanel.vue';
import AdminSettingsGroup from '../../components/AdminSettingsGroup.vue';

import type { AdminEmailTestResult } from '@aasb/contracts';

const { data, isPending, isError, error, refetch } = useQuery({
  queryKey: ['admin', 'email'],
  queryFn: getAdminEmail,
});

const to = ref('');
const sending = ref(false);
const result = ref<AdminEmailTestResult | null>(null);
const failure = ref('');

watch(
  data,
  (value) => {
    if (value?.test_recipient) to.value = value.test_recipient;
  },
  { immediate: true },
);

const transportLabel = computed(() => (data.value?.transport === 'smtp' ? 'SMTP' : 'Log (development)'));

async function send(): Promise<void> {
  if (sending.value) return;
  sending.value = true;
  result.value = null;
  failure.value = '';
  try {
    result.value = await sendAdminTestEmail(to.value.trim() ? { to: to.value.trim() } : {});
  } catch (value) {
    failure.value = value instanceof Error ? value.message : 'Could not send the test email.';
  } finally {
    sending.value = false;
  }
}
</script>

<template>
  <AdminPageHeader
    title="Email"
    lede="The transport and sender are deployment configuration. SMTP credentials never leave the server; this page can send a test and store a default recipient."
  />

  <div class="admin-stack">
    <div v-if="isError" class="admin-state is-error" role="alert">
      <p>{{ error instanceof Error ? error.message : 'Could not load the email settings.' }}</p>
      <div>
        <button class="btn btn-secondary btn-sm" type="button" @click="refetch()">Try again</button>
      </div>
    </div>

    <template v-else>
      <AdminPanel
        title="Transport"
        subtitle="Read-only; change it in the deployment environment (D6)."
        icon="mail"
        tone="teal"
      >
        <div v-if="isPending" class="admin-skeleton" style="width: 65%"></div>
        <dl v-else-if="data" class="admin-kv">
          <dt>Transport</dt>
          <dd>{{ transportLabel }}</dd>
          <dt>Sender</dt>
          <dd class="mono">{{ data.from }}</dd>
          <dt>Web URL</dt>
          <dd class="mono">{{ data.web_url }}</dd>
          <template v-if="data.smtp">
            <dt>SMTP host</dt>
            <dd class="mono">{{ data.smtp.host }}</dd>
            <dt>Port</dt>
            <dd>{{ data.smtp.port }}</dd>
            <dt>Secure</dt>
            <dd>{{ data.smtp.secure ? 'Yes' : 'No' }}</dd>
            <dt>Authentication</dt>
            <dd>{{ data.smtp.has_auth ? 'Configured (credentials hidden)' : 'No auth' }}</dd>
          </template>
        </dl>
      </AdminPanel>

      <AdminSettingsGroup
        group="email"
        title="Test recipient"
        subtitle="Used when the test field is left empty. Stored in the typed settings registry."
        icon="mail"
        tone="teal"
      />

      <AdminPanel
        title="Send test email"
        subtitle="Proves the active transport without touching the outbox."
        icon="mail"
        tone="blue"
      >
        <div class="email-test">
          <label class="field">
            <span class="field-label">Recipient</span>
            <input
              v-model="to"
              class="input"
              type="email"
              placeholder="you@example.com"
              aria-label="Test email recipient"
              autocomplete="off"
            />
            <span class="field-hint">Leave empty to use the stored test recipient or your account email.</span>
          </label>
          <button class="btn btn-primary" type="button" :disabled="sending" @click="send">
            {{ sending ? 'Sending…' : 'Send test email' }}
          </button>
        </div>

        <div v-if="failure" class="admin-banner is-error" role="alert">{{ failure }}</div>
        <div
          v-else-if="result"
          class="admin-banner"
          :class="result.sent || result.logged ? 'is-success' : 'is-warning'"
          role="status"
        >
          {{ result.message }}
        </div>
      </AdminPanel>
    </template>
  </div>
</template>

<style scoped>
.email-test {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  gap: var(--space-12);
  align-items: end;
  margin-bottom: var(--space-12);
}

@media (max-width: 640px) {
  .email-test {
    grid-template-columns: minmax(0, 1fr);
  }
}
</style>
