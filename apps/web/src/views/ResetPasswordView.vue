<script setup lang="ts">
import { computed, ref } from 'vue';
import { RouterLink, useRoute } from 'vue-router';

import { resetPassword } from '../api/auth';
import { ApiError } from '../api/client';
import AuthLayout from '../components/AuthLayout.vue';

const route = useRoute();
const token = computed(() => (typeof route.query['token'] === 'string' ? route.query['token'] : ''));

const password = ref('');
const confirmation = ref('');
const pending = ref(false);
const done = ref(false);
const error = ref<string | null>(null);

const invalidLink = computed(() => token.value.length === 0);

async function submit(): Promise<void> {
  if (pending.value) return;

  error.value = null;

  if (password.value.length < 8) {
    error.value = 'Use at least eight characters.';
    return;
  }
  if (password.value !== confirmation.value) {
    error.value = 'The two passwords do not match.';
    return;
  }

  pending.value = true;

  try {
    await resetPassword({ token: token.value, new_password: password.value });
    done.value = true;
  } catch (failure) {
    error.value =
      failure instanceof ApiError && failure.code === 'INVALID_REQUEST'
        ? 'This reset link is invalid or has expired. Request a new one.'
        : failure instanceof ApiError
          ? failure.message
          : 'Something went wrong. Try again.';
  } finally {
    pending.value = false;
  }
}
</script>

<template>
  <AuthLayout
    title="Choose a new password"
    subtitle="The link can be used once. Every other session will be signed out."
  >
    <div v-if="invalidLink" class="done">
      <p class="form-error" role="alert">This link is missing its token.</p>
      <RouterLink class="btn btn-secondary btn-block" :to="{ name: 'forgot' }">Request a new link</RouterLink>
    </div>

    <div v-else-if="done" class="done">
      <p class="form-success" role="status">Password updated. Sign in with your new password.</p>
      <RouterLink class="btn btn-primary btn-block" :to="{ name: 'login' }">Sign in</RouterLink>
    </div>

    <form v-else class="form" novalidate @submit.prevent="submit">
      <div class="field">
        <label class="field-label" for="password">New password</label>
        <input
          id="password"
          v-model="password"
          class="input"
          type="password"
          name="new-password"
          autocomplete="new-password"
          minlength="8"
          required
          :disabled="pending"
        />
        <span class="field-hint">At least eight characters.</span>
      </div>

      <div class="field">
        <label class="field-label" for="confirmation">Confirm password</label>
        <input
          id="confirmation"
          v-model="confirmation"
          class="input"
          type="password"
          name="confirm-password"
          autocomplete="new-password"
          minlength="8"
          required
          :disabled="pending"
        />
      </div>

      <p v-if="error" class="form-error" role="alert">{{ error }}</p>

      <button class="btn btn-primary btn-block" type="submit" :disabled="pending">
        {{ pending ? 'Saving…' : 'Set new password' }}
      </button>
    </form>
  </AuthLayout>
</template>

<style scoped>
.done {
  display: grid;
  gap: var(--space-16);
}
</style>
