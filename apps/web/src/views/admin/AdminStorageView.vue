<script setup lang="ts">
import { useQuery } from '@tanstack/vue-query';
import { computed } from 'vue';

import { getAdminStorage } from '../../api/admin';
import AdminPageHeader from '../../components/AdminPageHeader.vue';
import AdminPanel from '../../components/AdminPanel.vue';
import { formatBytes, formatQuantity, formatTimestamp } from '../../lib/format';

const { data, isPending, isError, error, refetch } = useQuery({
  queryKey: ['admin', 'storage'],
  queryFn: getAdminStorage,
});

const metrics = computed(() => {
  const value = data.value;
  if (!value) return [];
  return [
    {
      label: 'Documents',
      value: formatQuantity(value.total_documents),
      hint: 'Metadata rows, not bytes',
      tone: 'blue',
    },
    { label: 'Total size', value: formatBytes(value.total_size_bytes), hint: 'Sum of recorded sizes', tone: 'green' },
    {
      label: 'Missing bytes',
      value: formatQuantity(value.missing_bytes),
      hint: 'Rows without size or hash',
      tone: 'rose',
    },
    {
      label: 'Duplicate hashes',
      value: formatQuantity(value.duplicate_hash_groups),
      hint: `${formatQuantity(value.duplicate_rows)} rows share a hash`,
      tone: 'amber',
    },
  ];
});
</script>

<template>
  <AdminPageHeader
    title="Storage health"
    lede="Read-only document storage counters. There is no destructive action here; missing or duplicate rows are for support and the migration owner."
  />

  <div class="admin-stack">
    <div v-if="isError" class="admin-state is-error" role="alert">
      <p>{{ error instanceof Error ? error.message : 'Could not load storage health.' }}</p>
      <div>
        <button class="btn btn-secondary btn-sm" type="button" @click="refetch()">Try again</button>
      </div>
    </div>

    <template v-else>
      <section v-if="isPending" class="metric-grid" aria-hidden="true">
        <article v-for="index in 4" :key="index" class="metric tone-neutral">
          <div class="metric-head"><span class="admin-skeleton" style="width: 55%"></span></div>
          <div class="metric-body"><span class="admin-skeleton" style="width: 40%; height: 22px"></span></div>
        </article>
      </section>
      <section v-else class="metric-grid is-four" aria-label="Storage totals">
        <article v-for="metric in metrics" :key="metric.label" class="metric" :class="`tone-${metric.tone}`">
          <div class="metric-head">
            <span class="metric-label">{{ metric.label }}</span>
          </div>
          <div class="metric-body">
            <span class="metric-value">{{ metric.value }}</span>
            <span class="metric-hint">{{ metric.hint }}</span>
          </div>
        </article>
      </section>

      <AdminPanel
        title="Provider"
        subtitle="Where bytes are read from; metadata is in the database."
        icon="database"
        tone="slate"
      >
        <dl v-if="data" class="admin-kv">
          <dt>Storage provider</dt>
          <dd class="mono">{{ data.provider }}</dd>
          <dt>Generated</dt>
          <dd>{{ formatTimestamp(data.generated_at) }}</dd>
          <dt>Missing bytes</dt>
          <dd>
            {{ formatQuantity(data.missing_bytes) }} document rows have no size or hash. They render as “file
            unavailable”.
          </dd>
        </dl>
      </AdminPanel>

      <div class="storage-split">
        <AdminPanel
          title="By section"
          subtitle="Initial, adjuster, editor and final report groups."
          icon="file"
          tone="blue"
          flush
        >
          <div class="admin-table-wrap">
            <table class="admin-table storage-table">
              <colgroup>
                <col style="width: 50%" />
                <col style="width: 25%" />
                <col style="width: 25%" />
              </colgroup>
              <thead>
                <tr>
                  <th scope="col">Section</th>
                  <th scope="col">Documents</th>
                  <th scope="col">Size</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="section in data?.sections ?? []" :key="section.section_code">
                  <td data-label="Section">
                    <span class="mono">{{ section.section_code }}</span>
                  </td>
                  <td data-label="Documents">{{ formatQuantity(section.documents) }}</td>
                  <td data-label="Size">{{ formatBytes(section.size_bytes) }}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </AdminPanel>

        <AdminPanel title="By type" subtitle="Document types, including untyped rows." icon="tags" tone="teal" flush>
          <div class="admin-table-wrap">
            <table class="admin-table storage-table">
              <colgroup>
                <col style="width: 50%" />
                <col style="width: 25%" />
                <col style="width: 25%" />
              </colgroup>
              <thead>
                <tr>
                  <th scope="col">Type</th>
                  <th scope="col">Documents</th>
                  <th scope="col">Size</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="type in data?.types ?? []" :key="type.document_type_id ?? 'none'">
                  <td data-label="Type">{{ type.name }}</td>
                  <td data-label="Documents">{{ formatQuantity(type.documents) }}</td>
                  <td data-label="Size">{{ formatBytes(type.size_bytes) }}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </AdminPanel>
      </div>
    </template>
  </div>
</template>

<style scoped>
.storage-split {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: var(--space-16);
  align-items: start;
}

.storage-table {
  min-width: 0;
}

.storage-table thead th {
  padding: 9px 12px;
}

@media (max-width: 1000px) {
  .storage-split {
    grid-template-columns: minmax(0, 1fr);
  }
}
</style>
