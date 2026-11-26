<script setup lang="ts">
import { computed, nextTick, ref } from 'vue';
import { RouterLink, useRoute, useRouter } from 'vue-router';

import type { SignInRequest } from '@aasb/contracts';

import { ApiError } from '../api/client';
import AuthLayout from '../components/AuthLayout.vue';
import { useTenantBranding } from '../composables/useTenantBranding';
import { useAuthStore } from '../stores/auth';

const auth = useAuthStore();
const route = useRoute();
const router = useRouter();
const { slug: tenantSlug, tenant, isError: tenantError } = useTenantBranding();

/** An explicit or subdomain workspace that the public lookup cannot resolve is not a password problem. */
const workspaceMissing = computed(() => Boolean(tenantSlug.value) && tenantError.value);

const email = ref('');
const password = ref('');
const code = ref('');
const recovery = ref('');
const step = ref<'credentials' | 'mfa'>('credentials');
const useRecovery = ref(false);
const pending = ref(false);
const error = ref<string | null>(null);

const codeInput = ref<HTMLInputElement | null>(null);
const recoveryInput = ref<HTMLInputElement | null>(null);

const submitLabel = computed(() => {
  if (step.value === 'credentials') return 'Sign in';
  return useRecovery.value ? 'Sign in with recovery code' : 'Verify and sign in';
});

const pendingLabel = computed(() => (step.value === 'credentials' ? 'Signing in…' : 'Verifying…'));

function messageFor(failure: unknown): string {
  if (failure instanceof ApiError) {
    if (failure.code === 'INVALID_CREDENTIALS') {
      return step.value === 'mfa' ? 'That code is not valid. Try the next one.' : 'Email or password is incorrect.';
    }
    if (failure.code === 'RATE_LIMITED') return 'Too many attempts. Try again in a few minutes.';
    if (failure.code === 'MFA_REQUIRED') return 'Enter the code from your authenticator app.';
    return failure.message;
  }
  return 'Something went wrong. Try again.';
}

async function submit(): Promise<void> {
  if (pending.value) return;

  if (workspaceMissing.value) {
    error.value = 'That workspace could not be found. Check the sign-in link.';
    return;
  }

  if (!email.value.trim() || !password.value) {
    error.value = 'Enter your email and password.';
    return;
  }

  if (step.value === 'mfa') {
    if (useRecovery.value ? !recovery.value.trim() : !/^\d{6}$/.test(code.value.trim())) {
      error.value = useRecovery.value ? 'Enter a recovery code.' : 'Enter the six-digit code.';
      return;
    }
  }

  error.value = null;
  pending.value = true;

  try {
    const input: SignInRequest = {
      email: email.value.trim(),
      password: password.value,
      ...(tenant.value
        ? { tenant_slug: tenant.value.slug }
        : tenantSlug.value
          ? { tenant_slug: tenantSlug.value }
          : {}),
      ...(step.value === 'mfa'
        ? useRecovery.value
          ? { recovery_code: recovery.value.trim() }
          : { totp_code: code.value.trim() }
        : {}),
    };

    const outcome = await auth.signIn(input);

    if (outcome === 'mfa-required') {
      step.value = 'mfa';
      await nextTick();
      codeInput.value?.focus();
      return;
    }

    const redirect = typeof route.query['redirect'] === 'string' ? route.query['redirect'] : '/';
    await router.replace(redirect);
  } catch (failure) {
    error.value = messageFor(failure);
  } finally {
    pending.value = false;
  }
}

async function toggleRecovery(): Promise<void> {
  useRecovery.value = !useRecovery.value;
  error.value = null;
  code.value = '';
  recovery.value = '';
  await nextTick();
  (useRecovery.value ? recoveryInput.value : codeInput.value)?.focus();
}

function startOver(): void {
  step.value = 'credentials';
  useRecovery.value = false;
  code.value = '';
  recovery.value = '';
  error.value = null;
}
</script>

<template>
  <AuthLayout title="Sign in" subtitle="Use your ADJors account. Access is recorded in the audit log.">
    <form class="form" novalidate @submit.prevent="submit">
      <p v-if="tenant" class="workspace-note">
        Workspace: <strong>{{ tenant.name }}</strong>
      </p>

      <template v-if="step === 'credentials'">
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

        <div class="field">
          <div class="field-row">
            <label class="field-label" for="password">Password</label>
            <RouterLink class="field-hint" :to="{ name: 'forgot' }">Forgot password?</RouterLink>
          </div>
          <input
            id="password"
            v-model="password"
            class="input"
            type="password"
            name="password"
            autocomplete="current-password"
            required
            :disabled="pending"
          />
        </div>
      </template>

      <template v-else>
        <p class="mfa-note">
          Password accepted for <strong>{{ email }}</strong>. Enter the six-digit code from your authenticator app.
        </p>

        <div v-if="!useRecovery" class="field">
          <label class="field-label" for="code">Authentication code</label>
          <input
            id="code"
            ref="codeInput"
            v-model="code"
            class="input input-code"
            name="code"
            inputmode="numeric"
            autocomplete="one-time-code"
            pattern="[0-9]{6}"
            maxlength="6"
            placeholder="000000"
            required
            :disabled="pending"
          />
        </div>

        <div v-else class="field">
          <label class="field-label" for="recovery">Recovery code</label>
          <input
            id="recovery"
            ref="recoveryInput"
            v-model="recovery"
            class="input input-code"
            name="recovery"
            autocomplete="off"
            autocapitalize="characters"
            spellcheck="false"
            placeholder="ABCDE-FGHIJ"
            maxlength="64"
            required
            :disabled="pending"
          />
        </div>
      </template>

      <p v-if="error" class="form-error" role="alert">{{ error }}</p>

      <button class="btn btn-primary btn-block" type="submit" :disabled="pending">
        {{ pending ? pendingLabel : submitLabel }}
      </button>

      <div v-if="step === 'mfa'" class="mfa-actions">
        <button type="button" class="btn-link" @click="toggleRecovery">
          {{ useRecovery ? 'Use an authenticator code' : 'Use a recovery code' }}
        </button>
        <button type="button" class="btn-link" @click="startOver">Start over</button>
      </div>
    </form>
  </AuthLayout>
</template>

<style scoped>
.workspace-note {
  color: var(--color-ash-gray);
  font-size: var(--text-date);
}

.workspace-note strong {
  color: var(--color-graphite);
  font-weight: var(--weight-medium);
}

.mfa-note {
  color: var(--color-graphite);
  font-size: var(--text-ui);
  line-height: 1.54;
}

.mfa-note strong {
  color: var(--color-ink);
  font-weight: var(--weight-medium);
}

.input-code {
  font-family: var(--font-mono);
  font-size: 15px;
  letter-spacing: 0.12em;
}

.mfa-actions {
  display: flex;
  justify-content: space-between;
  gap: var(--space-16);
}

.mfa-actions .btn-link {
  font-size: var(--text-date);
}
</style>
