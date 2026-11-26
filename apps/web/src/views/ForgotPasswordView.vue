<script setup lang="ts">
import { ref } from 'vue';
import { RouterLink } from 'vue-router';

import { ApiError } from '../api/client';
import { forgotPassword } from '../api/auth';
import AuthLayout from '../components/AuthLayout.vue';
import { useTenantBranding } from '../composables/useTenantBranding';

const email = ref('');
const pending = ref(false);
const sent = ref(false);
const error = ref<string | null>(null);
const { slug: tenantSlug, tenant } = useTenantBranding();

async function submit(): Promise<void> {
  if (pending.value) return;

  if (!email.value.trim()) {
    error.value = 'Enter your email address.';
    return;
  }

  pending.value = true;
  error.value = null;

  try {
    await forgotPassword(email.value.trim(), tenant.value?.slug ?? tenantSlug.value);
    sent.value = true;
  } catch (failure) {
    error.value = failure instanceof ApiError ? failure.message : 'Something went wrong. Try again.';
  } finally {
    pending.value = false;
  }
}
</script>

<template>
  <AuthLayout
    title="Reset your password"
    subtitle="Enter your email address and we will send a single-use link if the account exists."
  >
    <div v-if="sent" class="done">
      <p class="form-success" role="status">
        If that address belongs to an active account, a reset link is on its way.
      </p>
      <p class="form-note">The link expires shortly and can be used once.</p>
      <RouterLink class="btn btn-secondary btn-block" :to="{ name: 'login' }">Back to sign in</RouterLink>
    </div>

    <form v-else class="form" novalidate @submit.prevent="submit">
      <div class="field">
        <label class="field-label" for="email">Email</label>
        <input
          id="email"
          v-model="email"
          class="input"
          type="email"
          name="email"
          autocomplete="username"
          autocapitalize="none"
          spellcheck="false"
          required
          :disabled="pending"
        />
      </div>

      <p v-if="error" class="form-error" role="alert">{{ error }}</p>

      <button class="btn btn-primary btn-block" type="submit" :disabled="pending">
        {{ pending ? 'Sending…' : 'Send reset link' }}
      </button>

      <RouterLink class="back" :to="{ name: 'login' }">Back to sign in</RouterLink>
    </form>
  </AuthLayout>
</template>

<style scoped>
.done {
  display: grid;
  gap: var(--space-16);
}

.back {
  justify-self: center;
  color: var(--color-graphite);
  font-size: var(--text-date);
}
</style>
