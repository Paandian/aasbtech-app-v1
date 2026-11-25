import { casefileWhere, resolveCasefileScope } from '../scope/casefile-scope.js';

import type { AuthContext } from '../auth/context.js';
import type { PrismaClient } from '../generated/prisma/client.js';
import type { Document } from '@aasb/contracts';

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
};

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
        select: {
          id: true,
          casefile_id: true,
          section_code: true,
          document_type_id: true,
          document_type: { select: { name_en: true } },
          original_name: true,
          mime_type: true,
          size_bytes: true,
          sha256: true,
          uploaded_by: true,
          uploaded_at: true,
        },
      });

      return rows.map((row) => ({
        id: Number(row.id),
        casefile_id: Number(row.casefile_id),
        section_code: row.section_code as Document['section_code'],
        document_type_id: row.document_type_id === null ? null : Number(row.document_type_id),
        document_type_name: row.document_type?.name_en ?? null,
        original_name: row.original_name,
        mime_type: row.mime_type,
        size_bytes: row.size_bytes === null ? null : Number(row.size_bytes),
        sha256: row.sha256,
        uploaded_by: row.uploaded_by === null ? null : Number(row.uploaded_by),
        uploaded_at: row.uploaded_at.toISOString(),
        // The migration left size and hash NULL exactly where the file was never on the volume (decision 28).
        has_file: row.sha256 !== null && row.size_bytes !== null,
      }));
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
  };
}
