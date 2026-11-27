<script setup lang="ts">
import { useQuery } from '@tanstack/vue-query';
import { computed, ref } from 'vue';

import type { CasefileAssignFields, CasefileDetail } from '@aasb/contracts';

import { updateCasefile } from '../api/casefiles';
import { ApiError } from '../api/client';
import { getMasterReference } from '../api/reference';
import { applyTransition } from '../api/transitions';
import AppDialog from './AppDialog.vue';

/**
 * The V3 "Edit casefile" field set, in V3's order: department, classification, branch, insurer, handler, reference,
 * dates, vehicle, place of loss, insured, comment. Saves fields only — the stage never changes here.
 */
const props = withDefaults(defineProps<{ casefile: CasefileDetail; assignBranch?: boolean }>(), {
  assignBranch: false,
});
const emit = defineEmits<{ close: []; saved: [] }>();

const {
  data: master,
  isPending: masterPending,
  isError: masterFailed,
} = useQuery({
  queryKey: ['reference', 'master'],
  queryFn: getMasterReference,
  staleTime: 5 * 60 * 1000,
});

const text = (value: string | null): string => value ?? '';
const id = (value: number | null | undefined): number | '' => value ?? '';

const departmentId = ref<number | ''>(id(props.casefile.department?.id));
const classificationId = ref<number | ''>(id(props.casefile.file_classification?.id));
const branchId = ref<number | ''>(id(props.casefile.branch_id));
const insurerId = ref<number | ''>(id(props.casefile.insurer_id));
const handlerId = ref<number | ''>(id(props.casefile.handler?.id));
const claimNo = ref(text(props.casefile.claim_no));
const receivedAt = ref(text(props.casefile.received_at));
const vehicleNo = ref(text(props.casefile.vehicle_no));
const dateOfLoss = ref(text(props.casefile.date_of_loss));
const stateId = ref<number | ''>(id(props.casefile.state?.id));
const districtId = ref<number | ''>(id(props.casefile.district?.id));
const placeOfLoss = ref(text(props.casefile.place_of_loss));
const insuredName = ref(text(props.casefile.insured_name));
const insurerComment = ref(text(props.casefile.insurer_comment));

const classifications = computed(() =>
  departmentId.value === ''
    ? []
    : (master.value?.classifications ?? []).filter((row) => row.department_id === departmentId.value),
);

const handlers = computed(() =>
  insurerId.value === '' ? [] : (master.value?.handlers ?? []).filter((row) => row.insurer_id === insurerId.value),
);

const districts = computed(() =>
  stateId.value === '' ? [] : (master.value?.districts ?? []).filter((row) => row.state_id === stateId.value),
);

/** Only send what actually changed, so the audit event names real edits. */
function buildPatch(): Record<string, unknown> {
  const patch: Record<string, unknown> = {};
  const compareId = (key: string, next: number | '', before: number | null): void => {
    const value = next === '' ? null : Number(next);
    if (value !== before) patch[key] = value;
  };
  const compareText = (key: string, next: string, before: string | null): void => {
    const value = next.trim() === '' ? null : next.trim();
    if (value !== before) patch[key] = value;
  };

  compareId('department_id', departmentId.value, props.casefile.department?.id ?? null);
  compareId('file_classification_id', classificationId.value, props.casefile.file_classification?.id ?? null);
  compareId('branch_id', branchId.value, props.casefile.branch_id);
  compareId('insurer_id', insurerId.value, props.casefile.insurer_id);
  compareId('handler_id', handlerId.value, props.casefile.handler?.id ?? null);
  compareId('state_id', stateId.value, props.casefile.state?.id ?? null);
  compareId('district_id', districtId.value, props.casefile.district?.id ?? null);

  compareText('claim_no', claimNo.value, props.casefile.claim_no);
  compareText('received_at', receivedAt.value, props.casefile.received_at);
  compareText('vehicle_no', vehicleNo.value, props.casefile.vehicle_no);
  compareText('date_of_loss', dateOfLoss.value, props.casefile.date_of_loss);
  compareText('place_of_loss', placeOfLoss.value, props.casefile.place_of_loss);
  compareText('insured_name', insuredName.value, props.casefile.insured_name);
  compareText('insurer_comment', insurerComment.value, props.casefile.insurer_comment);

  return patch;
}

const saving = ref(false);
const error = ref<string | null>(null);

async function saveAssign(): Promise<void> {
  if (branchId.value === '') {
    error.value = 'Choose the branch that will receive the file.';
    return;
  }
  if (departmentId.value === '' || insurerId.value === '') {
    error.value = 'The department and insurer are required.';
    return;
  }
  if (claimNo.value.trim() === '' || receivedAt.value === '' || dateOfLoss.value === '') {
    error.value = 'The claim number, date of assignment and date of loss are required.';
    return;
  }
  if (insurerComment.value.trim() === '') {
    error.value = "Enter the insurer's comment.";
    return;
  }

  const fields: CasefileAssignFields = {
    department_id: Number(departmentId.value),
    insurer_id: Number(insurerId.value),
    claim_no: claimNo.value.trim(),
    date_of_assignment: receivedAt.value,
    date_of_loss: dateOfLoss.value,
    insurer_comment: insurerComment.value.trim(),
    file_classification_id: classificationId.value === '' ? null : Number(classificationId.value),
    handler_id: handlerId.value === '' ? null : Number(handlerId.value),
    state_id: stateId.value === '' ? null : Number(stateId.value),
    ...(vehicleNo.value.trim() === '' ? {} : { vehicle_no: vehicleNo.value.trim() }),
    ...(placeOfLoss.value.trim() === '' ? {} : { place_of_loss: placeOfLoss.value.trim() }),
    ...(insuredName.value.trim() === '' ? {} : { insured_name: insuredName.value.trim() }),
  };

  saving.value = true;
  error.value = null;
  try {
    await applyTransition(
      props.casefile.id,
      {
        action: 'ASSIGN_BRANCH',
        branch_id: Number(branchId.value),
        casefile: fields,
        expected_version: props.casefile.row_version,
      },
      crypto.randomUUID(),
    );
    emit('saved');
  } catch (caught) {
    error.value =
      caught instanceof ApiError || caught instanceof Error ? caught.message : 'Could not assign the branch.';
  } finally {
    saving.value = false;
  }
}

async function save(): Promise<void> {
  if (props.assignBranch) {
    await saveAssign();
    return;
  }

  const patch = buildPatch();
  if (Object.keys(patch).length === 0) {
    error.value = 'Nothing has changed.';
    return;
  }

  saving.value = true;
  error.value = null;

  try {
    await updateCasefile(props.casefile.id, {
      ...patch,
      expected_version: props.casefile.row_version,
    } as never);
    emit('saved');
  } catch (caught) {
    error.value =
      caught instanceof ApiError || caught instanceof Error ? caught.message : 'Could not save the changes.';
  } finally {
    saving.value = false;
  }
}

/** Changing the department invalidates a classification that belongs to the old one. */
function onDepartmentChange(): void {
  if (!classifications.value.some((row) => row.id === classificationId.value)) classificationId.value = '';
}

/** Changing the state invalidates an area that belongs to the old one. */
function onStateChange(): void {
  if (!districts.value.some((row) => row.id === districtId.value)) districtId.value = '';
}
</script>

<template>
  <AppDialog
    :title="assignBranch ? 'Assign to branch' : 'Edit casefile'"
    :tone="assignBranch ? 'info' : 'warning'"
    wide
    @close="emit('close')"
  >
    <p v-if="assignBranch" class="note">
      Review the file, choose the receiving branch, and send it. The branch manager or clerk will accept it and assign
      an adjuster from that branch.
    </p>
    <p v-if="masterPending" class="note">Loading reference data…</p>
    <p v-else-if="masterFailed" class="note error">Could not load branches and insurers. Try again.</p>

    <div v-else class="grid">
      <label class="field">
        <span class="field-label">Department</span>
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
        <span class="field-label">Branch{{ assignBranch ? ' *' : '' }}</span>
        <select v-model="branchId" class="input">
          <option value="">—</option>
          <option v-for="row in master?.branches ?? []" :key="row.id" :value="row.id">
            {{ row.code }} — {{ row.name }}
          </option>
        </select>
        <span v-if="assignBranch" class="field-hint">The branch must be chosen before the file can be sent.</span>
      </label>

      <label class="field">
        <span class="field-label">Insurer</span>
        <select v-model="insurerId" class="input">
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
        <span class="field-label">Insurer's reference</span>
        <input v-model="claimNo" class="input" type="text" autocomplete="off" />
      </label>

      <label class="field">
        <span class="field-label">Date of assignment</span>
        <input v-model="receivedAt" class="input" type="date" />
      </label>

      <label class="field">
        <span class="field-label">Vehicle number</span>
        <input v-model="vehicleNo" class="input" type="text" autocomplete="off" />
      </label>

      <label class="field">
        <span class="field-label">Date of loss</span>
        <input v-model="dateOfLoss" class="input" type="date" />
      </label>

      <label class="field">
        <span class="field-label">State</span>
        <select v-model="stateId" class="input" @change="onStateChange">
          <option value="">—</option>
          <option v-for="row in master?.states ?? []" :key="row.id" :value="row.id">{{ row.name }}</option>
        </select>
      </label>

      <label v-if="!assignBranch" class="field">
        <span class="field-label">Area of loss</span>
        <select v-model="districtId" class="input" :disabled="stateId === ''">
          <option value="">—</option>
          <option v-for="row in districts" :key="row.id" :value="row.id">{{ row.name }}</option>
        </select>
        <span v-if="stateId === ''" class="field-hint">Choose a state first</span>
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
        <span class="field-label">Insurer's comment</span>
        <textarea v-model="insurerComment" class="input input-area" rows="3"></textarea>
      </label>
    </div>

    <p v-if="error" class="note error" role="alert">{{ error }}</p>

    <template #footer>
      <button class="btn btn-secondary btn-sm" type="button" :disabled="saving" @click="emit('close')">Cancel</button>
      <button class="btn btn-primary btn-sm" type="button" :disabled="saving || masterPending" @click="save">
        {{ saving ? 'Saving…' : assignBranch ? 'Send to branch' : 'Save' }}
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

.error {
  color: var(--color-regression-tomato);
}

@media (max-width: 560px) {
  .grid {
    grid-template-columns: 1fr;
  }
}
</style>
