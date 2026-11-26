import type { AdminNavIconName } from './adminIcons';
import type { AdminTone } from './adminUi';
import type { AdminMasterEntity } from '@aasb/contracts';

/**
 * The nine ADM-2 screens share one table, filter bar and dialog. This file is the per-entity difference: labels,
 * fields, which parent picker to show and the sentence that explains what a change means.
 */

export type MasterOptionSource = 'departments' | 'states' | 'insurers' | 'classifications';

export type MasterField = {
  key: string;
  label: string;
  type: 'text' | 'textarea' | 'number' | 'date' | 'select' | 'email';
  required?: boolean;
  /** Optional text sent as `null` when cleared. Ignored for numbers and dates. */
  nullable?: boolean;
  placeholder?: string;
  hint?: string;
  maxLength?: number;
  min?: number;
  max?: number;
  span?: 2;
  optionsFrom?: MasterOptionSource;
  /** Defaults the date field to today in Kuala Lumpur. */
  defaultToday?: boolean;
};

export type MasterSection = {
  title: string;
  fields: MasterField[];
};

export type MasterSortOption = { value: string; label: string };

export type MasterPageConfig = {
  entity: AdminMasterEntity;
  title: string;
  singular: string;
  plural: string;
  lede: string;
  icon: AdminNavIconName;
  tone: AdminTone;
  searchPlaceholder: string;
  sections: MasterSection[];
  defaultSort: string;
  sortOptions: MasterSortOption[];
  parent?: { label: string; source: MasterOptionSource; placeholder: string };
  referenceNote: string;
  createSubtitle: string;
  editSubtitle: string;
};

const CODE_HINT = 'Stored in upper case and unique within its scope.';
const EDIT_SUBTITLE = 'Changes are audited. Deactivation hides the row from pickers; history is never deleted.';

export const MASTER_CONFIGS: Record<AdminMasterEntity, MasterPageConfig> = {
  branch: {
    entity: 'branch',
    title: 'Branches',
    singular: 'branch',
    plural: 'branches',
    lede: 'The firm’s branches and the users, files and assignments each one holds. Codes appear in the AASB reference.',
    icon: 'building',
    tone: 'green',
    searchPlaceholder: 'Code or branch name',
    defaultSort: 'code',
    sortOptions: [
      { value: 'code', label: 'Code A–Z' },
      { value: '-code', label: 'Code Z–A' },
      { value: 'name', label: 'Name A–Z' },
      { value: '-name', label: 'Name Z–A' },
      { value: '-updated', label: 'Recently updated' },
    ],
    sections: [
      {
        title: 'Branch details',
        fields: [
          { key: 'code', label: 'Code', type: 'text', required: true, maxLength: 32, hint: CODE_HINT },
          { key: 'name', label: 'Name', type: 'text', required: true, maxLength: 120 },
        ],
      },
    ],
    referenceNote:
      'The code and name build new AASB references. Renaming a branch changes future references, not the ones already derived.',
    createSubtitle: 'Add a branch. It becomes available in assignee and scope pickers immediately.',
    editSubtitle: EDIT_SUBTITLE,
  },

  department: {
    entity: 'department',
    title: 'Departments',
    singular: 'department',
    plural: 'departments',
    lede: 'Departments own classifications, handlers and user postings. They do not scope visibility in V4.',
    icon: 'network',
    tone: 'green',
    searchPlaceholder: 'Code, name or description',
    defaultSort: 'code',
    sortOptions: [
      { value: 'code', label: 'Code A–Z' },
      { value: '-code', label: 'Code Z–A' },
      { value: 'name', label: 'Name A–Z' },
      { value: '-name', label: 'Name Z–A' },
      { value: '-updated', label: 'Recently updated' },
    ],
    sections: [
      {
        title: 'Department details',
        fields: [
          { key: 'code', label: 'Code', type: 'text', required: true, maxLength: 32, hint: CODE_HINT },
          { key: 'name', label: 'Name', type: 'text', required: true, maxLength: 120 },
          {
            key: 'description',
            label: 'Description',
            type: 'textarea',
            nullable: true,
            maxLength: 255,
            span: 2,
          },
        ],
      },
    ],
    referenceNote:
      'The department name is part of the AASB reference. Changing it affects future references; existing references stay as they were.',
    createSubtitle: 'Add a department for classifications, handlers and user postings.',
    editSubtitle: EDIT_SUBTITLE,
  },

  classification: {
    entity: 'classification',
    title: 'File classifications',
    singular: 'classification',
    plural: 'classifications',
    lede: 'Classification codes inside a department. They build the reference and are the second half of a TAT rule.',
    icon: 'tags',
    tone: 'green',
    searchPlaceholder: 'Code or description',
    defaultSort: 'code',
    sortOptions: [
      { value: 'code', label: 'Code A–Z' },
      { value: '-code', label: 'Code Z–A' },
      { value: 'name', label: 'Description A–Z' },
      { value: '-updated', label: 'Recently updated' },
    ],
    parent: { label: 'Department', source: 'departments', placeholder: 'All departments' },
    sections: [
      {
        title: 'Classification details',
        fields: [
          {
            key: 'department_id',
            label: 'Department',
            type: 'select',
            required: true,
            optionsFrom: 'departments',
          },
          { key: 'code', label: 'Code', type: 'text', required: true, maxLength: 32, hint: CODE_HINT },
          {
            key: 'description',
            label: 'Description',
            type: 'text',
            nullable: true,
            maxLength: 120,
            span: 2,
          },
        ],
      },
    ],
    referenceNote:
      'The code is part of the AASB reference. It must be unique within the department; TAT rules use the same pair.',
    createSubtitle: 'Add a classification inside a department.',
    editSubtitle: EDIT_SUBTITLE,
  },

  state: {
    entity: 'state',
    title: 'States',
    singular: 'state',
    plural: 'states',
    lede: 'States are the parent of districts and the place-of-loss lookup. Inactive states leave the pickers.',
    icon: 'map',
    tone: 'green',
    searchPlaceholder: 'Code or state name',
    defaultSort: 'name',
    sortOptions: [
      { value: 'name', label: 'Name A–Z' },
      { value: '-name', label: 'Name Z–A' },
      { value: 'code', label: 'Code A–Z' },
      { value: '-updated', label: 'Recently updated' },
    ],
    sections: [
      {
        title: 'State details',
        fields: [
          { key: 'code', label: 'Code', type: 'text', required: true, maxLength: 32, hint: CODE_HINT },
          { key: 'name', label: 'Name', type: 'text', required: true, maxLength: 120 },
        ],
      },
    ],
    referenceNote:
      'Deactivation hides the state and its districts from new place-of-loss selections. Existing casefiles keep resolving.',
    createSubtitle: 'Add a state. Districts are added under it on the Districts page.',
    editSubtitle: EDIT_SUBTITLE,
  },

  district: {
    entity: 'district',
    title: 'Districts',
    singular: 'district',
    plural: 'districts',
    lede: 'District codes within a state, used for the place of loss. Codes must be unique inside the state.',
    icon: 'pin',
    tone: 'green',
    searchPlaceholder: 'Code or district name',
    defaultSort: 'code',
    sortOptions: [
      { value: 'code', label: 'Code A–Z' },
      { value: '-code', label: 'Code Z–A' },
      { value: 'name', label: 'Name A–Z' },
      { value: '-updated', label: 'Recently updated' },
    ],
    parent: { label: 'State', source: 'states', placeholder: 'All states' },
    sections: [
      {
        title: 'District details',
        fields: [
          { key: 'state_id', label: 'State', type: 'select', required: true, optionsFrom: 'states' },
          { key: 'code', label: 'Code', type: 'text', required: true, maxLength: 32, hint: CODE_HINT },
          { key: 'name', label: 'Name', type: 'text', required: true, maxLength: 120, span: 2 },
        ],
      },
    ],
    referenceNote:
      'Deactivation hides the district from new place-of-loss selections. Existing casefiles keep resolving.',
    createSubtitle: 'Add a district inside a state.',
    editSubtitle: EDIT_SUBTITLE,
  },

  insurer: {
    entity: 'insurer',
    title: 'Insurers',
    singular: 'insurer',
    plural: 'insurers',
    lede: 'Insurer records, their former name, address and the handlers and TAT rules that hang from them.',
    icon: 'briefcase',
    tone: 'amber',
    searchPlaceholder: 'Code, name or former name',
    defaultSort: 'name',
    sortOptions: [
      { value: 'name', label: 'Name A–Z' },
      { value: '-name', label: 'Name Z–A' },
      { value: 'code', label: 'Code A–Z' },
      { value: '-updated', label: 'Recently updated' },
    ],
    sections: [
      {
        title: 'Insurer details',
        fields: [
          { key: 'code', label: 'Code', type: 'text', required: true, maxLength: 32, hint: CODE_HINT },
          { key: 'name', label: 'Name', type: 'text', required: true, maxLength: 160 },
          {
            key: 'former_name',
            label: 'Former name',
            type: 'text',
            nullable: true,
            maxLength: 160,
            span: 2,
          },
        ],
      },
      {
        title: 'Address',
        fields: [
          {
            key: 'address_line_1',
            label: 'Address line 1',
            type: 'text',
            nullable: true,
            maxLength: 160,
            span: 2,
          },
          {
            key: 'address_line_2',
            label: 'Address line 2',
            type: 'text',
            nullable: true,
            maxLength: 160,
            span: 2,
          },
          {
            key: 'address_line_3',
            label: 'Address line 3',
            type: 'text',
            nullable: true,
            maxLength: 160,
            span: 2,
          },
        ],
      },
    ],
    referenceNote:
      'Deactivation hides the insurer from new casefiles and pickers. Existing files and TAT history stay resolvable.',
    createSubtitle: 'Add an insurer before its handlers and TAT thresholds.',
    editSubtitle: EDIT_SUBTITLE,
  },

  handler: {
    entity: 'handler',
    title: 'Handlers',
    singular: 'handler',
    plural: 'handlers',
    lede: 'Claim handlers attached to an insurer and, optionally, a department. New casefiles pick from the active list.',
    icon: 'headset',
    tone: 'amber',
    searchPlaceholder: 'Name, email or phone',
    defaultSort: 'name',
    sortOptions: [
      { value: 'name', label: 'Name A–Z' },
      { value: '-name', label: 'Name Z–A' },
      { value: '-updated', label: 'Recently updated' },
    ],
    parent: { label: 'Insurer', source: 'insurers', placeholder: 'All insurers' },
    sections: [
      {
        title: 'Handler details',
        fields: [
          { key: 'insurer_id', label: 'Insurer', type: 'select', required: true, optionsFrom: 'insurers' },
          {
            key: 'department_id',
            label: 'Department',
            type: 'select',
            nullable: true,
            optionsFrom: 'departments',
            hint: 'Optional. Used for routing and reporting.',
          },
          { key: 'name', label: 'Name', type: 'text', required: true, maxLength: 160, span: 2 },
        ],
      },
      {
        title: 'Contact',
        fields: [
          { key: 'office_phone', label: 'Office phone', type: 'text', nullable: true, maxLength: 40 },
          { key: 'mobile', label: 'Mobile', type: 'text', nullable: true, maxLength: 40 },
          { key: 'email', label: 'Email', type: 'email', nullable: true, maxLength: 160, span: 2 },
        ],
      },
    ],
    referenceNote:
      'Deactivation hides the handler from new casefiles. Existing files keep their handler; history is never deleted.',
    createSubtitle: 'Add a handler under an insurer.',
    editSubtitle: EDIT_SUBTITLE,
  },

  'tat-threshold': {
    entity: 'tat-threshold',
    title: 'TAT thresholds',
    singular: 'threshold',
    plural: 'thresholds',
    lede: 'Effective-dated alert and maximum days per insurer and file classification. Ranges cannot overlap.',
    icon: 'clock',
    tone: 'amber',
    searchPlaceholder: 'Insurer or classification',
    defaultSort: '-effective_from',
    sortOptions: [
      { value: '-effective_from', label: 'Start date — newest' },
      { value: 'effective_from', label: 'Start date — oldest' },
      { value: '-updated', label: 'Recently updated' },
    ],
    parent: { label: 'Insurer', source: 'insurers', placeholder: 'All insurers' },
    sections: [
      {
        title: 'Threshold scope',
        fields: [
          { key: 'insurer_id', label: 'Insurer', type: 'select', required: true, optionsFrom: 'insurers' },
          {
            key: 'file_classification_id',
            label: 'File classification',
            type: 'select',
            required: true,
            optionsFrom: 'classifications',
            span: 2,
          },
          { key: 'alert_days', label: 'Alert days', type: 'number', required: true, min: 0, max: 3650 },
          { key: 'max_days', label: 'Maximum days', type: 'number', required: true, min: 0, max: 3650 },
        ],
      },
      {
        title: 'Effective window',
        fields: [
          {
            key: 'effective_from',
            label: 'Effective from',
            type: 'date',
            required: true,
            defaultToday: true,
          },
          {
            key: 'effective_to',
            label: 'Effective to',
            type: 'date',
            nullable: true,
            hint: 'Leave empty for an open-ended threshold. Deactivating closes it today.',
          },
        ],
      },
    ],
    referenceNote:
      'Alert days must not exceed maximum days. Only one open threshold may cover an insurer and classification at a time.',
    createSubtitle: 'Add an effective-dated threshold. Overlapping windows are rejected.',
    editSubtitle: 'Changes are audited. Deactivating closes the window; the historical row is kept.',
  },

  'document-type': {
    entity: 'document-type',
    title: 'Document types',
    singular: 'document type',
    plural: 'document types',
    lede: 'The bilingual list behind the upload dialog. Inactive types disappear from the picker.',
    icon: 'file',
    tone: 'teal',
    searchPlaceholder: 'Code, English or Malay name',
    defaultSort: 'code',
    sortOptions: [
      { value: 'code', label: 'Code A–Z' },
      { value: '-code', label: 'Code Z–A' },
      { value: 'name', label: 'English name A–Z' },
      { value: '-updated', label: 'Recently updated' },
    ],
    sections: [
      {
        title: 'Document type',
        fields: [
          { key: 'code', label: 'Code', type: 'text', required: true, maxLength: 40, hint: CODE_HINT },
          { key: 'name_en', label: 'English name', type: 'text', required: true, maxLength: 120 },
          {
            key: 'name_ms',
            label: 'Malay name',
            type: 'text',
            nullable: true,
            maxLength: 120,
            span: 2,
            hint: 'Optional until the owner signs off the Malay wording.',
          },
        ],
      },
    ],
    referenceNote:
      'Deactivation removes the type from new uploads. Existing documents keep their stored type and history.',
    createSubtitle: 'Add a document type to the upload picker.',
    editSubtitle: EDIT_SUBTITLE,
  },
};

export function masterFields(config: MasterPageConfig): MasterField[] {
  return config.sections.flatMap((section) => section.fields);
}
