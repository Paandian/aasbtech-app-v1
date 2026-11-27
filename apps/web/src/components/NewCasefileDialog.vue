<script setup lang="ts">
import { useQuery } from '@tanstack/vue-query';
import { computed, ref } from 'vue';

import type { CasefileCreate, CasefileCreateResult } from '@aasb/contracts';

import { createCasefile } from '../api/casefiles';
import { ApiError } from '../api/client';
import { getMasterReference } from '../api/reference';
import AppDialog from './AppDialog.vue';

/**
 * The V3 Add Case dialog, in V3's field order. Required fields are the ones V3 disabled the button for: department,
 * insurer, claim number, date of assignment, date of loss and the insurer's comment. Branch and classification stay
 * optional; a branch-scoped creator must still choose one of their branches, which the API enforces.
 */
const emit = defineEmits<{ close: []; created: [result: CasefileCreateResult, openAfterSave: boolean] }>();

const {
  data: master,
  isPending: masterPending,
  isError: masterFailed,
} = useQuery({
  queryKey: ['reference', 'master'],
  queryFn: getMasterReference,
  staleTime: 5 * 60 * 1000,
});

const departmentId = ref<number | ''>('');
const classificationId = ref<number | ''>('');
const branchId = ref<number | ''>('');
const insurerId = ref<number | ''>('');
const handlerId = ref<number | ''>('');
const claimNo = ref('');
const dateOfAssignment = ref('');
const dateOfLoss = ref('');
const vehicleNo = ref('');
const stateId = ref<number | ''>('');
const placeOfLoss = ref('');
const insuredName = ref('');
const insurerComment = ref('');

const classifications = computed(() =>
  departmentId.value === ''
    ? []
    : (master.value?.classifications ?? []).filter((row) => row.department_id === departmentId.value),
);

const handlers = computed(() =>
  insurerId.value === '' ? [] : (master.value?.handlers ?? []).filter((row) => row.insurer_id === insurerId.value),
);

/** Changing the department invalidates a classification that belongs to the old one. */
function onDepartmentChange(): void {
  if (!classifications.value.some((row) => row.id === classificationId.value)) classificationId.value = '';
}

/** Changing the insurer invalidates a handler that belongs to the old one. */
function onInsurerChange(): void {
  if (!handlers.value.some((row) => row.id === handlerId.value)) handlerId.value = '';
}

const saving = ref(false);
const error = ref<string | null>(null);
const openAfterSave = ref(false);

function validate(): string | null {
  if (departmentId.value === '') return 'Choose a department.';
  if (insurerId.value === '') return 'Choose an insurer.';
  if (claimNo.value.trim() === '') return 'Enter the insurer claim number.';
  if (dateOfAssignment.value === '') return 'Enter the date of assignment.';
  if (dateOfLoss.value === '') return 'Enter the date of loss.';
  if (insurerComment.value.trim() === '') return "Enter the insurer's comment.";
  return null;
}

async function submit(): Promise<void> {
  const problem = validate();
  if (problem) {
    error.value = problem;
    return;
  }

  saving.value = true;
  error.value = null;

  const input: CasefileCreate = {
    department_id: Number(departmentId.value),
    insurer_id: Number(insurerId.value),
    claim_no: claimNo.value.trim(),
    date_of_assignment: dateOfAssignment.value,
    date_of_loss: dateOfLoss.value,
    insurer_comment: insurerComment.value.trim(),
    ...(classificationId.value === '' ? {} : { file_classification_id: Number(classificationId.value) }),
    ...(branchId.value === '' ? {} : { branch_id: Number(branchId.value) }),
    ...(handlerId.value === '' ? {} : { handler_id: Number(handlerId.value) }),
    ...(vehicleNo.value.trim() === '' ? {} : { vehicle_no: vehicleNo.value.trim() }),
    ...(stateId.value === '' ? {} : { state_id: Number(stateId.value) }),
    ...(placeOfLoss.value.trim() === '' ? {} : { place_of_loss: placeOfLoss.value.trim() }),
    ...(insuredName.value.trim() === '' ? {} : { insured_name: insuredName.value.trim() }),
  };

  try {
    emit('created', await createCasefile(input), openAfterSave.value);
  } catch (caught) {
    error.value =
      caught instanceof ApiError || caught instanceof Error ? caught.message : 'Could not register the casefile.';
  } finally {
    saving.value = false;
  }
}
</script>

<template>
  <AppDialog title="Register casefile" tone="info" wide @close="emit('close')">
    <p v-if="masterPending" class="note">Loading reference data…</p>
    <p v-else-if="masterFailed" class="note error">Could not load branches and insurers. Try again.</p>

    <div v-else class="grid">
      <label class="field">
        <span class="field-label">Department *</span>
        <select v-model="departmentId" class="input" @change="onDepartmentChange">
          <option value="">—</option>
          <option v-for="row in master?.departments ?? []" :key="row.id" :value="row.id">{{ row.name }}</option>
        </select>
      </label>

      <label class="field">
        <span class="field-label">File classification</span>
        <select v-model="classificationId" class="input" :disabled="departmentId === ''">
          <option value="">—</option>
          <option v-for="row in classifications" :key="row.id" :value="row.id">{{ row.code }}</option>
        </select>
        <span v-if="departmentId === ''" class="field-hint">Choose a department first</span>
      </label>

      <label class="field">
        <span class="field-label">Branch</span>
        <select v-model="branchId" class="input">
          <option value="">—</option>
          <option v-for="row in master?.branches ?? []" :key="row.id" :value="row.id">
            {{ row.code }} — {{ row.name }}
          </option>
        </select>
        <span class="field-hint">Branch-scoped roles must choose one of their branches.</span>
      </label>

      <label class="field">
        <span class="field-label">Insurer *</span>
        <select v-model="insurerId" class="input" @change="onInsurerChange">
          <option value="">—</option>
          <option v-for="row in master?.insurers ?? []" :key="row.id" :value="row.id">{{ row.name }}</option>
        </select>
      </label>

      <label class="field">
        <span class="field-label">Claim handler</span>
        <select v-model="handlerId" class="input" :disabled="insurerId === ''">
          <option value="">—</option>
          <option v-for="row in handlers" :key="row.id" :value="row.id">{{ row.name }}</option>
        </select>
        <span v-if="insurerId === ''" class="field-hint">Choose an insurer first</span>
      </label>

      <label class="field">
        <span class="field-label">Claim number *</span>
        <input v-model="claimNo" class="input" type="text" autocomplete="off" />
      </label>

      <label class="field">
        <span class="field-label">Date of assignment *</span>
        <input v-model="dateOfAssignment" class="input" type="date" />
      </label>

      <label class="field">
        <span class="field-label">Date of loss *</span>
        <input v-model="dateOfLoss" class="input" type="date" />
      </label>

      <label class="field">
        <span class="field-label">Vehicle number</span>
        <input v-model="vehicleNo" class="input" type="text" autocomplete="off" />
      </label>

      <label class="field">
        <span class="field-label">State</span>
        <select v-model="stateId" class="input">
          <option value="">—</option>
          <option v-for="row in master?.states ?? []" :key="row.id" :value="row.id">{{ row.name }}</option>
        </select>
      </label>

      <label class="field">
        <span class="field-label">Place of loss</span>
        <input v-model="placeOfLoss" class="input" type="text" autocomplete="off" />
      </label>

      <label class="field">
        <span class="field-label">Insured name</span>
        <input v-model="insuredName" class="input" type="text" autocomplete="off" />
      </label>

      <label class="field field-wide">
        <span class="field-label">Insurer's comment *</span>
        <textarea v-model="insurerComment" class="input input-area" rows="3"></textarea>
      </label>
    </div>

    <label class="post-save">
      <input v-model="openAfterSave" type="checkbox" />
      <span>Open the casefile after saving</span>
    </label>

    <p v-if="error" class="note error" role="alert">{{ error }}</p>

    <template #footer>
      <button class="btn btn-secondary btn-sm" type="button" :disabled="saving" @click="emit('close')">Cancel</button>
      <button class="btn btn-primary btn-sm" type="button" :disabled="saving || masterPending" @click="submit">
        {{ saving ? 'Registering…' : 'Register casefile' }}
      </button>
    </template>
  </AppDialog>
</template>

<style scoped>
.grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: var(--space-12) var(--space-16);
}

.field-wide {
  grid-column: 1 / -1;
}

.input-area {
  height: auto;
  min-height: 76px;
  padding: var(--space-10) var(--space-12);
  resize: vertical;
}

.note {
  margin: 0;
  color: var(--color-graphite);
  font-size: var(--text-ui);
}

.post-save {
  display: flex;
  align-items: center;
  gap: var(--space-8);
  color: var(--color-graphite);
  font-size: var(--text-date);
  cursor: pointer;
}

.post-save input {
  accent-color: var(--color-primary);
}

.error {
  color: var(--color-regression-tomato);
}

@media (max-width: 560px) {
  .grid {
    grid-template-columns: 1fr;
  }
}
</style>
