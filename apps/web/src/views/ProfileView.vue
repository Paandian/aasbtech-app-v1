<script setup lang="ts">
import { useQuery, useQueryClient } from '@tanstack/vue-query';
import { computed, reactive, ref, watch } from 'vue';

import { changePassword, startMfaEnrolment, verifyMfaEnrolment } from '../api/auth';
import { deleteAccountPhoto, getAccountProfile, updateAccountProfile, uploadAccountPhoto } from '../api/account';
import AppShell from '../components/AppShell.vue';
import AppDialog from '../components/AppDialog.vue';
import UserAvatar from '../components/UserAvatar.vue';
import { roleLabel, sortRoles } from '../lib/roles';
import { useAuthStore } from '../stores/auth';
import { useToastStore } from '../stores/toast';

import type { AccountProfile } from '@aasb/contracts';

const auth = useAuthStore();
const toast = useToastStore();
const queryClient = useQueryClient();

const profileQuery = useQuery({ queryKey: ['account', 'profile'], queryFn: getAccountProfile });
const profile = computed<AccountProfile | null>(() => profileQuery.data.value ?? null);

const form = reactive({
  full_name: '',
  phone: '',
  address: '',
  emergency_contact_name: '',
  emergency_contact_phone: '',
});
const saving = ref(false);
const formError = ref('');
const formNotice = ref('');

watch(
  profile,
  (value) => {
    if (!value) return;
    form.full_name = value.full_name;
    form.phone = value.phone ?? '';
    form.address = value.address ?? '';
    form.emergency_contact_name = value.emergency_contact_name ?? '';
    form.emergency_contact_phone = value.emergency_contact_phone ?? '';
  },
  { immediate: true },
);

const roleList = computed(() => sortRoles(profile.value?.roles ?? []));

async function saveProfile(): Promise<void> {
  if (saving.value) return;
  if (form.full_name.trim().length === 0) {
    formError.value = 'Full name is required.';
    return;
  }
  saving.value = true;
  formError.value = '';
  formNotice.value = '';
  try {
    const updated = await updateAccountProfile({
      full_name: form.full_name.trim(),
      phone: form.phone.trim() || null,
      address: form.address.trim() || null,
      emergency_contact_name: form.emergency_contact_name.trim() || null,
      emergency_contact_phone: form.emergency_contact_phone.trim() || null,
    });
    await queryClient.invalidateQueries({ queryKey: ['account', 'profile'] });
    if (auth.user) auth.setUser({ ...auth.user, full_name: updated.full_name });
    formNotice.value = 'Profile saved.';
    toast.push('Profile saved.', 'success');
  } catch (error) {
    formError.value = error instanceof Error ? error.message : 'Could not save the profile.';
  } finally {
    saving.value = false;
  }
}

/* Avatar ------------------------------------------------------------------------------------------------------- */

const photoInput = ref<HTMLInputElement | null>(null);
const uploadingPhoto = ref(false);
const photoError = ref('');

function choosePhoto(): void {
  photoInput.value?.click();
}

async function onPhotoSelected(event: Event): Promise<void> {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  input.value = '';
  if (!file || uploadingPhoto.value) return;

  uploadingPhoto.value = true;
  photoError.value = '';
  try {
    await uploadAccountPhoto(file);
    await queryClient.invalidateQueries({ queryKey: ['account'] });
    toast.push('Profile photo updated.', 'success');
  } catch (error) {
    photoError.value = error instanceof Error ? error.message : 'Could not upload the photo.';
  } finally {
    uploadingPhoto.value = false;
  }
}

async function removePhoto(): Promise<void> {
  if (uploadingPhoto.value) return;
  uploadingPhoto.value = true;
  photoError.value = '';
  try {
    await deleteAccountPhoto();
    await queryClient.invalidateQueries({ queryKey: ['account'] });
    toast.push('Profile photo removed.', 'success');
  } catch (error) {
    photoError.value = error instanceof Error ? error.message : 'Could not remove the photo.';
  } finally {
    uploadingPhoto.value = false;
  }
}

/* Password ----------------------------------------------------------------------------------------------------- */

const password = reactive({ current: '', next: '', confirm: '' });
const passwordSaving = ref(false);
const passwordError = ref('');
const passwordNotice = ref('');

async function savePassword(): Promise<void> {
  if (passwordSaving.value) return;
  if (password.next.length < 8) {
    passwordError.value = 'The new password must be at least 8 characters.';
    return;
  }
  if (password.next !== password.confirm) {
    passwordError.value = 'The new password and confirmation do not match.';
    return;
  }
  passwordSaving.value = true;
  passwordError.value = '';
  passwordNotice.value = '';
  try {
    await changePassword({ current_password: password.current, new_password: password.next });
    password.current = '';
    password.next = '';
    password.confirm = '';
    passwordNotice.value = 'Password changed.';
    toast.push('Password changed.', 'success');
  } catch (error) {
    passwordError.value = error instanceof Error ? error.message : 'Could not change the password.';
  } finally {
    passwordSaving.value = false;
  }
}

/* Login alerts ------------------------------------------------------------------------------------------------ */

const alertsWarning = ref(false);
const alertsSaving = ref(false);
const alertsError = ref('');
const alertsEnabled = computed(() => profile.value?.tat_alerts_on_login ?? true);

async function saveAlertPreference(next: boolean): Promise<void> {
  if (alertsSaving.value) return;
  alertsSaving.value = true;
  alertsError.value = '';
  try {
    await updateAccountProfile({ tat_alerts_on_login: next });
    await queryClient.invalidateQueries({ queryKey: ['account', 'profile'] });
    alertsWarning.value = false;
    toast.push(next ? 'Login alerts enabled.' : 'Login alerts disabled.', 'success');
  } catch (error) {
    alertsError.value = error instanceof Error ? error.message : 'Could not update the login-alert preference.';
  } finally {
    alertsSaving.value = false;
  }
}

function onAlertsToggle(event: Event): void {
  const input = event.target as HTMLInputElement;
  if (!input.checked) {
    input.checked = true;
    alertsWarning.value = true;
    return;
  }
  void saveAlertPreference(true);
}

/* MFA ---------------------------------------------------------------------------------------------------------- */

const mfa = reactive({
  secret: '',
  url: '',
  code: '',
  recovery: [] as string[],
  busy: false,
  error: '',
});

async function beginMfa(): Promise<void> {
  if (mfa.busy) return;
  mfa.busy = true;
  mfa.error = '';
  try {
    const result = await startMfaEnrolment();
    mfa.secret = result.secret;
    mfa.url = result.otpauth_url;
    mfa.code = '';
    mfa.recovery = [];
  } catch (error) {
    mfa.error = error instanceof Error ? error.message : 'Could not start MFA enrolment.';
  } finally {
    mfa.busy = false;
  }
}

async function confirmMfa(): Promise<void> {
  if (mfa.busy || !/^\d{6}$/.test(mfa.code)) {
    mfa.error = 'Enter the six-digit code from the authenticator.';
    return;
  }
  mfa.busy = true;
  mfa.error = '';
  try {
    const result = await verifyMfaEnrolment(mfa.code);
    mfa.recovery = result.recovery_codes;
    mfa.secret = '';
    mfa.url = '';
    mfa.code = '';
    await queryClient.invalidateQueries({ queryKey: ['account', 'profile'] });
    toast.push('Two-factor authentication enabled.', 'success');
  } catch (error) {
    mfa.error = error instanceof Error ? error.message : 'Could not verify the code.';
  } finally {
    mfa.busy = false;
  }
}
</script>

<template>
  <AppShell>
    <nav class="breadcrumb" aria-label="Breadcrumb"><span>Profile</span></nav>

    <header class="page-head">
      <div>
        <p class="eyebrow">Account</p>
        <h1>My profile</h1>
        <p class="lede">Your contact details, work profile and sign-in security. Only you can edit this page.</p>
      </div>
    </header>

    <div v-if="profileQuery.isPending.value" class="state">Loading profile.</div>
    <div v-else-if="profileQuery.isError.value" class="state state-error" role="alert">
      <p>
        {{
          profileQuery.error.value instanceof Error ? profileQuery.error.value.message : 'Could not load the profile.'
        }}
      </p>
      <button class="btn btn-secondary btn-sm" type="button" @click="profileQuery.refetch()">Try again</button>
    </div>

    <div v-else-if="profile" class="profile-grid">
      <section class="profile-card profile-hero">
        <UserAvatar :size="76" />
        <div class="hero-copy">
          <h2>{{ profile.full_name }}</h2>
          <p>{{ profile.position || 'Position not set' }}</p>
          <p class="hero-meta">
            <span>{{ profile.employee_id || 'No employee id' }}</span>
            <span>{{ profile.user_code || 'No user code' }}</span>
          </p>
        </div>
        <div class="hero-actions">
          <input
            ref="photoInput"
            class="visually-hidden"
            type="file"
            accept="image/jpeg,image/png,image/gif,image/webp,image/bmp,image/tiff"
            @change="onPhotoSelected"
          />
          <button class="btn btn-secondary btn-sm" type="button" :disabled="uploadingPhoto" @click="choosePhoto">
            {{ uploadingPhoto ? 'Uploading.' : profile.photo_key ? 'Replace photo' : 'Upload photo' }}
          </button>
          <button
            v-if="profile.photo_key"
            class="btn-link"
            type="button"
            :disabled="uploadingPhoto"
            @click="removePhoto"
          >
            Remove
          </button>
          <p v-if="photoError" class="form-error" role="alert">{{ photoError }}</p>
        </div>
      </section>

      <section class="profile-card">
        <header class="profile-card-head">
          <h2>Personal information</h2>
          <p>Your name and contact details.</p>
        </header>
        <form class="form-grid" @submit.prevent="saveProfile">
          <label class="field">
            <span class="field-label">Full name</span>
            <input v-model="form.full_name" class="input" maxlength="160" required />
          </label>
          <label class="field">
            <span class="field-label">Username</span>
            <input class="input" :value="profile.username" disabled />
          </label>
          <label class="field">
            <span class="field-label">Email</span>
            <input class="input" :value="profile.email ?? ''" disabled />
            <span class="field-hint">Admin-managed.</span>
          </label>
          <label class="field">
            <span class="field-label">Phone</span>
            <input v-model="form.phone" class="input" maxlength="40" inputmode="tel" />
          </label>
          <label class="field field-wide">
            <span class="field-label">Address</span>
            <textarea v-model="form.address" class="input input-area" rows="3" maxlength="2000"></textarea>
          </label>
          <label class="field">
            <span class="field-label">Emergency contact</span>
            <input v-model="form.emergency_contact_name" class="input" maxlength="160" />
          </label>
          <label class="field">
            <span class="field-label">Emergency phone</span>
            <input v-model="form.emergency_contact_phone" class="input" maxlength="40" inputmode="tel" />
          </label>
          <p v-if="formError" class="form-error field-wide" role="alert">{{ formError }}</p>
          <p v-if="formNotice" class="form-success field-wide" role="status">{{ formNotice }}</p>
          <div class="form-actions field-wide">
            <button class="btn btn-primary btn-sm" type="submit" :disabled="saving">
              {{ saving ? 'Saving.' : 'Save profile' }}
            </button>
          </div>
        </form>
      </section>

      <section class="profile-card">
        <header class="profile-card-head">
          <h2>Work information</h2>
          <p>Admin-managed role and scope.</p>
        </header>
        <dl class="profile-facts">
          <div>
            <dt>Employee id</dt>
            <dd>{{ profile.employee_id || '-' }}</dd>
          </div>
          <div>
            <dt>User code</dt>
            <dd>{{ profile.user_code || '-' }}</dd>
          </div>
          <div>
            <dt>Position</dt>
            <dd>{{ profile.position || '-' }}</dd>
          </div>
          <div>
            <dt>NRIC</dt>
            <dd>{{ profile.nric_on_file ? 'On file' : 'Not on file' }}</dd>
          </div>
        </dl>
        <div class="chip-block">
          <span class="field-label">Roles</span>
          <span class="chip-row">
            <span v-for="role in roleList" :key="role" class="profile-chip">{{ roleLabel(role) }}</span>
          </span>
        </div>
        <div class="chip-block">
          <span class="field-label">Branches</span>
          <span class="chip-row">
            <span v-for="branch in profile.branches" :key="branch.id" class="profile-chip">
              {{ branch.code }} - {{ branch.name }}
            </span>
            <span v-if="profile.branches.length === 0" class="empty-chip">None</span>
          </span>
        </div>
        <div class="chip-block">
          <span class="field-label">Departments</span>
          <span class="chip-row">
            <span v-for="department in profile.departments" :key="department.id" class="profile-chip">
              {{ department.name }}
            </span>
            <span v-if="profile.departments.length === 0" class="empty-chip">None</span>
          </span>
        </div>
      </section>

      <section class="profile-card">
        <header class="profile-card-head">
          <h2>Change password</h2>
          <p>Use at least eight characters.</p>
        </header>
        <form class="form-grid" @submit.prevent="savePassword">
          <label class="field field-wide">
            <span class="field-label">Current password</span>
            <input v-model="password.current" class="input" type="password" autocomplete="current-password" required />
          </label>
          <label class="field">
            <span class="field-label">New password</span>
            <input v-model="password.next" class="input" type="password" autocomplete="new-password" required />
          </label>
          <label class="field">
            <span class="field-label">Confirm new password</span>
            <input v-model="password.confirm" class="input" type="password" autocomplete="new-password" required />
          </label>
          <p v-if="passwordError" class="form-error field-wide" role="alert">{{ passwordError }}</p>
          <p v-if="passwordNotice" class="form-success field-wide" role="status">{{ passwordNotice }}</p>
          <div class="form-actions field-wide">
            <button class="btn btn-primary btn-sm" type="submit" :disabled="passwordSaving">
              {{ passwordSaving ? 'Changing.' : 'Change password' }}
            </button>
          </div>
        </form>
      </section>

      <section class="profile-card">
        <header class="profile-card-head">
          <h2>Two-factor authentication</h2>
          <p>{{ profile.mfa_enabled ? 'Enabled for this account.' : 'Add an authenticator app to your sign-in.' }}</p>
        </header>

        <template v-if="profile.mfa_enabled">
          <p class="profile-note">MFA is on. Ask an administrator to reset it if you lose the device.</p>
        </template>
        <template v-else>
          <button
            v-if="!mfa.secret"
            class="btn btn-secondary btn-sm"
            type="button"
            :disabled="mfa.busy"
            @click="beginMfa"
          >
            {{ mfa.busy ? 'Starting.' : 'Set up authenticator' }}
          </button>
          <div v-else class="mfa-setup">
            <p class="profile-note">Add this secret to your authenticator app, then enter the six-digit code.</p>
            <code class="secret">{{ mfa.secret }}</code>
            <code class="secret secret-url">{{ mfa.url }}</code>
            <label class="field">
              <span class="field-label">Six-digit code</span>
              <input v-model="mfa.code" class="input" inputmode="numeric" maxlength="6" autocomplete="one-time-code" />
            </label>
            <button class="btn btn-primary btn-sm" type="button" :disabled="mfa.busy" @click="confirmMfa">
              {{ mfa.busy ? 'Verifying.' : 'Verify and enable' }}
            </button>
          </div>
          <div v-if="mfa.recovery.length > 0" class="recovery">
            <p class="profile-note">Save these recovery codes somewhere safe. They are shown once.</p>
            <code v-for="code in mfa.recovery" :key="code" class="secret">{{ code }}</code>
          </div>
          <p v-if="mfa.error" class="form-error" role="alert">{{ mfa.error }}</p>
        </template>
      </section>

      <section class="profile-card">
        <header class="profile-card-head">
          <h2>Login alerts</h2>
          <p>Choose whether the TAT attention dialog opens when you sign in.</p>
        </header>
        <label class="check-row">
          <input type="checkbox" :checked="alertsEnabled" :disabled="alertsSaving" @change="onAlertsToggle" />
          <span>Show overdue alerts on login</span>
        </label>
        <p class="profile-note">
          Turning this off stops the acknowledgement dialog only. The Welcome page still shows the alert and max/overdue
          summary, and you can turn this back on here.
        </p>
        <p v-if="alertsError" class="form-error" role="alert">{{ alertsError }}</p>
      </section>
    </div>

    <AppDialog v-if="alertsWarning" title="Disable login alerts?" tone="warning" @close="alertsWarning = false">
      <p class="profile-note">
        You will no longer see the TAT attention dialog when you sign in. The Welcome page will still show the overdue
        counts and list. You can enable the dialog again from this page.
      </p>
      <template #footer>
        <button class="btn btn-secondary btn-sm" type="button" :disabled="alertsSaving" @click="alertsWarning = false">
          Keep alerts
        </button>
        <button
          class="btn btn-danger btn-sm"
          type="button"
          :disabled="alertsSaving"
          @click="saveAlertPreference(false)"
        >
          {{ alertsSaving ? 'Disabling.' : 'Disable alerts' }}
        </button>
      </template>
    </AppDialog>
  </AppShell>
</template>

<style scoped>
.breadcrumb {
  margin-bottom: var(--space-12);
  color: var(--color-ash-gray);
  font-size: var(--text-date);
}

.page-head {
  margin-bottom: var(--space-24);
}

.eyebrow {
  margin: 0 0 4px;
  color: var(--color-primary);
  font-size: var(--text-label);
  font-weight: var(--weight-medium);
  letter-spacing: 0.4px;
  text-transform: uppercase;
}

h1 {
  margin: 0;
  color: var(--color-ink);
  font-size: var(--text-heading);
  font-weight: var(--weight-w450);
  letter-spacing: -0.6px;
}

.lede {
  max-width: 620px;
  margin: 6px 0 0;
  color: var(--color-graphite);
  font-size: var(--text-ui);
}

.profile-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: var(--space-16);
}

.profile-card {
  display: grid;
  align-content: start;
  gap: var(--space-16);
  padding: var(--space-22);
  border: 1px solid var(--color-hairline);
  border-radius: var(--radius-card);
  background: var(--color-paper);
  box-shadow: var(--shadow-hairline-lift);
}

.profile-hero {
  grid-column: 1 / -1;
  grid-template-columns: auto minmax(0, 1fr) auto;
  align-items: center;
}

.hero-copy h2 {
  margin: 0;
  color: var(--color-ink);
  font-size: 22px;
  font-weight: var(--weight-w450);
}

.hero-copy p {
  margin: 3px 0 0;
  color: var(--color-graphite);
  font-size: var(--text-ui);
}

.hero-meta {
  display: flex;
  gap: 12px;
  color: var(--color-ash-gray) !important;
  font-size: var(--text-date) !important;
}

.hero-actions {
  display: flex;
  align-items: center;
  gap: 10px;
}

.profile-card-head h2 {
  margin: 0;
  color: var(--color-ink);
  font-size: 15px;
  font-weight: var(--weight-medium);
}

.profile-card-head p {
  margin: 3px 0 0;
  color: var(--color-ash-gray);
  font-size: var(--text-date);
}

.form-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: var(--space-12);
}

.field-wide {
  grid-column: 1 / -1;
}

.input-area {
  height: auto;
  min-height: 76px;
  padding: 10px var(--space-12);
  resize: vertical;
}

.form-actions {
  display: flex;
  justify-content: flex-end;
}

.form-error {
  margin: 0;
  color: var(--color-danger);
  font-size: var(--text-date);
}

.form-success {
  margin: 0;
  color: var(--color-success);
  font-size: var(--text-date);
}

.profile-facts {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 12px;
  margin: 0;
}

.profile-facts dt {
  color: var(--color-ash-gray);
  font-size: var(--text-label);
  text-transform: uppercase;
}

.profile-facts dd {
  margin: 2px 0 0;
  color: var(--color-ink);
  font-size: var(--text-ui);
}

.chip-block {
  display: grid;
  gap: 6px;
}

.chip-row {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.profile-chip,
.empty-chip {
  display: inline-flex;
  padding: 3px 8px;
  border-radius: var(--radius-pill);
  background: var(--color-chip-gray);
  color: var(--color-graphite);
  font-size: 11px;
}

.empty-chip {
  color: var(--color-ash-gray);
}

.profile-note {
  margin: 0;
  color: var(--color-graphite);
  font-size: var(--text-date);
}

.check-row {
  display: flex;
  align-items: center;
  gap: var(--space-8);
  color: var(--color-ink);
  font-size: var(--text-ui);
  cursor: pointer;
}

.mfa-setup,
.recovery {
  display: grid;
  gap: 10px;
}

.secret {
  display: block;
  overflow-wrap: anywhere;
  padding: 8px 10px;
  border-radius: var(--radius-inner);
  background: var(--color-mist-panel);
  color: var(--color-ink);
  font-family: var(--font-mono);
  font-size: 11px;
}

.secret-url {
  color: var(--color-graphite);
}

.visually-hidden {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip: rect(0 0 0 0);
  white-space: nowrap;
}

@media (max-width: 900px) {
  .profile-grid {
    grid-template-columns: 1fr;
  }

  .profile-hero {
    grid-template-columns: auto minmax(0, 1fr);
  }

  .hero-actions {
    grid-column: 1 / -1;
  }
}

@media (max-width: 620px) {
  .form-grid,
  .profile-facts {
    grid-template-columns: 1fr;
  }
}
</style>
