import { AppError } from '../http/errors.js';
import { TENANT_PROFILE_SELECT, toTenantProfile, type TenantProfileRow } from '../tenant/profile.js';

import { recordAdminAudit } from './audit.js';

import type { AuthContext } from '../auth/context.js';
import type { PrismaClient } from '../generated/prisma/client.js';
import type { AdminRequestContext } from './users.js';
import type { TenantProfile, TenantProfileUpdate } from '@aasb/contracts';
import type { Logger } from 'pino';

/**
 * The tenant profile. The product is ADJors; the tenant is the firm whose workspace this is. The profile is read by the
 * signed-in shell through the session and by the sign-in page through the public lookup.
 *
 * No tenant row is ever deleted. The slug is unique; changing it changes the workspace identifier used in sign-in links.
 */
export type AdminTenantService = {
  get(auth: AuthContext): Promise<TenantProfile>;
  update(auth: AuthContext, input: TenantProfileUpdate, context: AdminRequestContext): Promise<TenantProfile>;
  publicProfile(slug?: string): Promise<TenantProfile>;
};

const TENANT_SELECT = TENANT_PROFILE_SELECT;

export function createAdminTenantService(prisma: PrismaClient, logger: Logger): AdminTenantService {
  async function requireTenant(id: bigint): Promise<TenantProfileRow> {
    const tenant = await prisma.tenant.findUnique({ where: { id }, select: TENANT_SELECT });
    if (!tenant) throw AppError.notFound('Tenant not found');
    return tenant;
  }

  return {
    async get(auth) {
      return toTenantProfile(await requireTenant(auth.tenant_id));
    },

    async update(auth, input, context) {
      const current = await requireTenant(auth.tenant_id);

      if (input.slug !== undefined && input.slug !== current.slug) {
        const clash = await prisma.tenant.findFirst({
          where: { slug: input.slug, id: { not: current.id } },
          select: { id: true },
        });
        if (clash) throw new AppError('DUPLICATE', 'That workspace slug is already in use');
      }

      const updated = await prisma.tenant.update({
        where: { id: auth.tenant_id },
        data: {
          ...(input.name === undefined ? {} : { name: input.name }),
          ...(input.short_name === undefined ? {} : { short_name: input.short_name }),
          ...(input.slug === undefined ? {} : { slug: input.slug }),
          ...(input.footer_note === undefined ? {} : { footer_note: input.footer_note }),
          ...(input.logo_url === undefined ? {} : { logo_url: input.logo_url }),
        },
        select: TENANT_SELECT,
      });

      const before = toTenantProfile(current);
      const after = toTenantProfile(updated);
      await recordAdminAudit(prisma, logger, {
        tenant_id: auth.tenant_id,
        actor_user_id: auth.user_id,
        action: 'ADMIN_TENANT_UPDATED',
        entity_type: 'tenant',
        entity_id: auth.tenant_id,
        ip: context.ip,
        user_agent: context.user_agent,
        before,
        after,
      });

      return after;
    },

    async publicProfile(slug) {
      const tenant = await prisma.tenant.findFirst({
        where: {
          status: 'ACTIVE',
          ...(slug === undefined ? {} : { slug }),
        },
        orderBy: { id: 'asc' },
        select: TENANT_SELECT,
      });
      if (!tenant) throw AppError.notFound('Tenant not found');
      return toTenantProfile(tenant);
    },
  };
}
