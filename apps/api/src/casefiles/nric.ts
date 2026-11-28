import { createSecretBox } from '../crypto/secret-box.js';
import { AppError } from '../http/errors.js';
import { casefileWhere, resolveCasefileScope } from '../scope/casefile-scope.js';

import { assertCanReadCasefiles } from './store.js';

import type { AuthContext } from '../auth/context.js';
import type { PrismaClient } from '../generated/prisma/client.js';
import type { CasefileNric, CasefileNricField } from '@aasb/contracts';

/**
 * `POST /casefiles/:id/nric/reveal` — the only path that turns sealed NRIC ciphertext back into a number.
 *
 * Two boundaries apply: `casefile.nric.read` (who may decrypt at all) and the normal casefile row scope (which files).
 * Detail-Search is tenant-wide, but a reveal is not: a branch user still cannot decrypt a file outside their branch.
 * One field per request keeps the audit trail meaningful, and the event payload records the field, never the value.
 */
export type CasefileNricService = {
  reveal(auth: AuthContext, casefileId: bigint, field: CasefileNricField, correlationId: string): Promise<CasefileNric>;
};

const COLUMNS = {
  insured: 'insured_nric_enc',
  driver: 'driver_nric_enc',
  third_party: 'third_party_nric_enc',
} as const;

export function createCasefileNricService(prisma: PrismaClient, encryptionKey: string): CasefileNricService {
  const secretBox = createSecretBox(encryptionKey);

  return {
    async reveal(auth, casefileId, field, correlationId) {
      assertCanReadCasefiles(auth);
      if (!auth.permissions.includes('casefile.nric.read')) {
        throw AppError.forbidden('Missing permission: casefile.nric.read');
      }

      const row = await prisma.casefile.findFirst({
        where: {
          id: casefileId,
          tenant_id: auth.tenant_id,
          deleted_at: null,
          ...casefileWhere(resolveCasefileScope(auth), auth.user_id),
        },
        select: {
          id: true,
          insured_nric_enc: true,
          driver_nric_enc: true,
          third_party_nric_enc: true,
        },
      });
      if (!row) throw AppError.notFound('Casefile not found');

      const sealed = row[COLUMNS[field]];
      const value = sealed === null ? null : secretBox.open(sealed, `casefile:${String(casefileId)}:${field}`);

      await prisma.casefileEvent.create({
        data: {
          tenant_id: auth.tenant_id,
          casefile_id: casefileId,
          event_code: 'NRIC_REVEALED',
          actor_user_id: auth.user_id,
          source: 'API',
          payload: { field },
          correlation_id: correlationId,
        },
      });

      return { field, value };
    },
  };
}
