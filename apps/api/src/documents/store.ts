import { casefileWhere, resolveCasefileScope } from '../scope/casefile-scope.js';

import type { AuthContext } from '../auth/context.js';
import type { PrismaClient } from '../generated/prisma/client.js';
import type { Document, DocumentSectionCode } from '@aasb/contracts';

export type CreateDocumentInput = {
  section_code: DocumentSectionCode;
  document_type_id: number | null;
  original_name: string;
  storage_key: string;
  mime_type: string | null;
  size_bytes: number;
  sha256: string;
  remark: string | null;
};

export type DeletedDocument = { casefile_id: number; storage_key: string };

/**
 * Document metadata and the key the storage provider resolves. Every query is scoped through the parent casefile, so a
 * document is visible exactly when its casefile is visible.
 */
export type DocumentStore = {
  listForCasefile(auth: AuthContext, casefileId: bigint): Promise<Document[] | null>;
  getForDownload(
    auth: AuthContext,
    documentId: bigint,
  ): Promise<{ storage_key: string; original_name: string; mime_type: string | null } | null>;
  /** Detail-Search download: tenant-only, restricted to FINAL reports. */
  getFinalReportForDownload(
    auth: AuthContext,
    documentId: bigint,
  ): Promise<{ storage_key: string; original_name: string; mime_type: string | null } | null>;
  create(auth: AuthContext, casefileId: bigint, input: CreateDocumentInput): Promise<Document | null>;
  delete(auth: AuthContext, documentId: bigint): Promise<DeletedDocument | null>;
};

type DocumentRow = {
  id: bigint;
  casefile_id: bigint;
  section_code: string;
  document_type_id: bigint | null;
  original_name: string;
  mime_type: string | null;
  size_bytes: bigint | null;
  sha256: string | null;
  remark: string | null;
  uploaded_by: bigint | null;
  uploaded_at: Date;
  document_type: { name_en: string } | null;
};

export function toDocument(row: DocumentRow): Document {
  return {
    id: Number(row.id),
    casefile_id: Number(row.casefile_id),
    section_code: row.section_code as Document['section_code'],
    document_type_id: row.document_type_id === null ? null : Number(row.document_type_id),
    document_type_name: row.document_type?.name_en ?? null,
    original_name: row.original_name,
    mime_type: row.mime_type,
    size_bytes: row.size_bytes === null ? null : Number(row.size_bytes),
    sha256: row.sha256,
    remark: row.remark,
    uploaded_by: row.uploaded_by === null ? null : Number(row.uploaded_by),
    uploaded_at: row.uploaded_at.toISOString(),
    // The migration left size and hash NULL exactly where the file was never on the volume (decision 28).
    has_file: row.sha256 !== null && row.size_bytes !== null,
  };
}

export const documentSelect = {
  id: true,
  casefile_id: true,
  section_code: true,
  document_type_id: true,
  original_name: true,
  mime_type: true,
  size_bytes: true,
  sha256: true,
  remark: true,
  uploaded_by: true,
  uploaded_at: true,
  document_type: { select: { name_en: true } },
} as const;

export function createDocumentStore(prisma: PrismaClient): DocumentStore {
  return {
    async listForCasefile(auth, casefileId) {
      const casefile = await prisma.casefile.findFirst({
        where: {
          id: casefileId,
          tenant_id: auth.tenant_id,
          deleted_at: null,
          ...casefileWhere(resolveCasefileScope(auth), auth.user_id),
        },
        select: { id: true },
      });

      if (!casefile) return null;

      const rows = await prisma.document.findMany({
        where: { casefile_id: casefileId, deleted_at: null },
        orderBy: [{ section_code: 'asc' }, { uploaded_at: 'desc' }],
        select: documentSelect,
      });

      return rows.map(toDocument);
    },

    async getForDownload(auth, documentId) {
      const row = await prisma.document.findFirst({
        where: {
          id: documentId,
          deleted_at: null,
          casefile: {
            is: {
              tenant_id: auth.tenant_id,
              deleted_at: null,
              ...casefileWhere(resolveCasefileScope(auth), auth.user_id),
            },
          },
        },
        select: { storage_key: true, original_name: true, mime_type: true },
      });

      return row ?? null;
    },

    async getFinalReportForDownload(auth, documentId) {
      const row = await prisma.document.findFirst({
        where: {
          id: documentId,
          tenant_id: auth.tenant_id,
          section_code: 'FINAL',
          deleted_at: null,
          casefile: { is: { tenant_id: auth.tenant_id, deleted_at: null } },
        },
        select: { storage_key: true, original_name: true, mime_type: true },
      });

      return row ?? null;
    },

    async create(auth, casefileId, input) {
      const casefile = await prisma.casefile.findFirst({
        where: {
          id: casefileId,
          tenant_id: auth.tenant_id,
          deleted_at: null,
          ...casefileWhere(resolveCasefileScope(auth), auth.user_id),
        },
        select: { id: true, phase: true, work_state: true },
      });
      if (!casefile) return null;

      const now = new Date();
      const row = await prisma.$transaction(async (tx) => {
        const created = await tx.document.create({
          data: {
            tenant_id: auth.tenant_id,
            casefile_id: casefileId,
            section_code: input.section_code,
            document_type_id: input.document_type_id === null ? null : BigInt(input.document_type_id),
            original_name: input.original_name,
            storage_key: input.storage_key,
            mime_type: input.mime_type,
            size_bytes: BigInt(input.size_bytes),
            sha256: input.sha256,
            remark: input.remark,
            uploaded_by: auth.user_id,
            uploaded_at: now,
          },
          select: documentSelect,
        });

        await tx.casefileEvent.create({
          data: {
            tenant_id: auth.tenant_id,
            casefile_id: casefileId,
            event_code: 'DOCUMENT_UPLOADED',
            phase_from: casefile.phase,
            phase_to: casefile.phase,
            state_from: casefile.work_state,
            state_to: casefile.work_state,
            actor_user_id: auth.user_id,
            source: 'API',
            payload: {
              document_id: Number(created.id),
              section_code: input.section_code,
              original_name: input.original_name,
              size_bytes: input.size_bytes,
              sha256: input.sha256,
              ...(input.remark ? { remark: input.remark } : {}),
            },
            occurred_at: now,
          },
        });

        return created;
      });

      return toDocument(row);
    },

    async delete(auth, documentId) {
      const row = await prisma.document.findFirst({
        where: {
          id: documentId,
          deleted_at: null,
          casefile: {
            is: {
              tenant_id: auth.tenant_id,
              deleted_at: null,
              ...casefileWhere(resolveCasefileScope(auth), auth.user_id),
            },
          },
        },
        select: {
          id: true,
          casefile_id: true,
          storage_key: true,
          original_name: true,
          casefile: { select: { phase: true, work_state: true } },
        },
      });
      if (!row) return null;

      const now = new Date();
      await prisma.$transaction([
        prisma.document.update({ where: { id: row.id }, data: { deleted_at: now } }),
        prisma.casefileEvent.create({
          data: {
            tenant_id: auth.tenant_id,
            casefile_id: row.casefile_id,
            event_code: 'DOCUMENT_DELETED',
            phase_from: row.casefile.phase,
            phase_to: row.casefile.phase,
            state_from: row.casefile.work_state,
            state_to: row.casefile.work_state,
            actor_user_id: auth.user_id,
            source: 'API',
            payload: { document_id: Number(row.id), original_name: row.original_name },
            occurred_at: now,
          },
        }),
      ]);

      return { casefile_id: Number(row.casefile_id), storage_key: row.storage_key };
    },
  };
}
