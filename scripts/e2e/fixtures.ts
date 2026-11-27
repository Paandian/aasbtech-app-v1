import 'dotenv/config';

import { hashPassword } from '../../apps/api/src/auth/password.js';
import { createPrismaClient } from '../../apps/api/src/db/prisma.js';
import {
  E2E_BRANCH,
  E2E_BULLETINS,
  E2E_DEPARTMENT,
  E2E_INSURER,
  E2E_PASSWORD,
  E2E_PREFIX,
  E2E_USERS,
} from '../../e2e/test-data.js';

import type { PrismaClient } from '../../apps/api/src/generated/prisma/client.js';

/**
 * Creates and removes the disposable ADM-8 browser fixtures. It only touches users prefixed `zz_e2e_`, the dedicated
 * `E2E-HQ` branch and notices titled `E2E `. Run with `pnpm exec tsx scripts/e2e/fixtures.ts seed|cleanup`.
 */

async function cleanup(prisma: PrismaClient): Promise<void> {
  // Casefiles registered by the browser flow. Cascades remove their events, assignments and document rows.
  await prisma.casefile.deleteMany({ where: { claim_no: { startsWith: 'E2E-' } } });

  const users = await prisma.user.findMany({
    where: { username: { startsWith: E2E_PREFIX } },
    select: { id: true, tenant_id: true },
  });
  const userIds = users.map((user) => user.id);
  const tenantIds = [...new Set(users.map((user) => user.tenant_id))];

  const notices = await prisma.bulletin.findMany({
    where: {
      OR: [...(userIds.length > 0 ? [{ created_by: { in: userIds } }] : []), { title: { startsWith: 'E2E ' } }],
    },
    select: { id: true },
  });
  const noticeIds = notices.map((notice) => notice.id);

  if (userIds.length > 0 || noticeIds.length > 0) {
    await prisma.auditEvent.deleteMany({
      where: {
        OR: [
          ...(userIds.length > 0 ? [{ actor_user_id: { in: userIds } }] : []),
          ...(userIds.length > 0 ? [{ entity_type: 'user', entity_id: { in: userIds } }] : []),
          ...(noticeIds.length > 0 ? [{ entity_type: 'bulletin', entity_id: { in: noticeIds } }] : []),
        ],
      },
    });
  }

  if (noticeIds.length > 0) {
    await prisma.bulletin.deleteMany({ where: { id: { in: noticeIds } } });
  }

  if (userIds.length > 0) {
    await Promise.all([
      prisma.refreshToken.deleteMany({ where: { user_id: { in: userIds } } }),
      prisma.passwordResetToken.deleteMany({ where: { user_id: { in: userIds } } }),
      prisma.mfaRecoveryCode.deleteMany({ where: { user_id: { in: userIds } } }),
      prisma.notification.deleteMany({ where: { user_id: { in: userIds } } }),
      prisma.userRole.deleteMany({ where: { user_id: { in: userIds } } }),
      prisma.userBranch.deleteMany({ where: { user_id: { in: userIds } } }),
      prisma.userDepartment.deleteMany({ where: { user_id: { in: userIds } } }),
    ]);
    await prisma.user.deleteMany({ where: { id: { in: userIds } } });
  }

  for (const tenantId of tenantIds) {
    await prisma.branch.deleteMany({ where: { tenant_id: tenantId, code: E2E_BRANCH.code } });
    await prisma.insurer.deleteMany({ where: { tenant_id: tenantId, code: E2E_INSURER.code } });
    await prisma.department.deleteMany({ where: { tenant_id: tenantId, code: E2E_DEPARTMENT.code } });
  }
}

async function seed(prisma: PrismaClient): Promise<void> {
  await cleanup(prisma);

  const tenant = await prisma.tenant.findFirst({
    where: { status: 'ACTIVE' },
    orderBy: { id: 'asc' },
    select: { id: true, code: true },
  });
  if (!tenant) throw new Error('E2E fixtures need an active tenant');

  const roleCodes = [
    ...new Set([E2E_USERS.super.role, E2E_USERS.admin.role, E2E_USERS.manager.role, E2E_USERS.ui.role]),
  ];
  const roles = await prisma.role.findMany({
    where: { tenant_id: tenant.id, code: { in: roleCodes } },
    select: { id: true, code: true },
  });
  const roleByCode = new Map(roles.map((role) => [role.code, role.id]));
  for (const code of roleCodes) {
    if (!roleByCode.has(code)) throw new Error(`E2E fixtures need the ${code} role`);
  }

  const branch = await prisma.branch.upsert({
    where: { tenant_id_code: { tenant_id: tenant.id, code: E2E_BRANCH.code } },
    update: { name: E2E_BRANCH.name, is_active: true, deleted_at: null },
    create: { tenant_id: tenant.id, code: E2E_BRANCH.code, name: E2E_BRANCH.name, is_active: true },
    select: { id: true },
  });

  // The casefile registration flow needs a department and an insurer; CI does not run the V3 ETL.
  await prisma.department.upsert({
    where: { tenant_id_code: { tenant_id: tenant.id, code: E2E_DEPARTMENT.code } },
    update: { name: E2E_DEPARTMENT.name, is_active: true, deleted_at: null },
    create: { tenant_id: tenant.id, code: E2E_DEPARTMENT.code, name: E2E_DEPARTMENT.name, is_active: true },
  });
  await prisma.insurer.upsert({
    where: { tenant_id_code: { tenant_id: tenant.id, code: E2E_INSURER.code } },
    update: { name: E2E_INSURER.name, is_active: true, deleted_at: null },
    create: { tenant_id: tenant.id, code: E2E_INSURER.code, name: E2E_INSURER.name, is_active: true },
  });

  const passwordHash = await hashPassword(E2E_PASSWORD);
  const userIds = new Map<string, bigint>();

  for (const fixture of [E2E_USERS.super, E2E_USERS.admin, E2E_USERS.manager]) {
    const user = await prisma.user.upsert({
      where: { tenant_id_username: { tenant_id: tenant.id, username: fixture.username } },
      update: {
        email: fixture.email,
        full_name: fixture.full_name,
        password_hash: passwordHash,
        is_active: true,
        deleted_at: null,
        failed_attempts: 0,
        locked_until: null,
        mfa_enabled: false,
        mfa_secret_enc: null,
      },
      create: {
        tenant_id: tenant.id,
        username: fixture.username,
        email: fixture.email,
        full_name: fixture.full_name,
        password_hash: passwordHash,
        is_active: true,
      },
      select: { id: true, username: true },
    });

    await prisma.userRole.deleteMany({ where: { user_id: user.id } });
    const roleId = roleByCode.get(fixture.role);
    if (!roleId) throw new Error(`E2E role ${fixture.role} is missing`);
    await prisma.userRole.create({ data: { user_id: user.id, role_id: roleId } });
    await prisma.userBranch.deleteMany({ where: { user_id: user.id } });
    if (fixture.branch) await prisma.userBranch.create({ data: { user_id: user.id, branch_id: branch.id } });

    userIds.set(user.username, user.id);
  }

  const creator = userIds.get(E2E_USERS.super.username);
  if (!creator) throw new Error('E2E super administrator was not created');

  const notices = [
    {
      title: E2E_BULLETINS.everyone,
      body: 'Visible on the sign-in board and to every signed-in user.',
      severity: 'info',
      audience_roles: [],
    },
    {
      title: E2E_BULLETINS.managers,
      body: 'Only managers see this inside the workspace.',
      severity: 'warning',
      audience_roles: ['manager'],
    },
    {
      title: E2E_BULLETINS.adjusters,
      body: 'Only adjusters see this inside the workspace.',
      severity: 'critical',
      audience_roles: ['adjuster'],
    },
  ];

  for (const notice of notices) {
    await prisma.bulletin.create({
      data: {
        tenant_id: tenant.id,
        title: notice.title,
        body: notice.body,
        severity: notice.severity,
        audience_roles: notice.audience_roles,
        audience_branch_ids: [],
        is_active: true,
        created_by: creator,
      },
    });
  }

  console.log(
    `E2E fixtures ready for ${tenant.code}: ${[E2E_USERS.super, E2E_USERS.admin, E2E_USERS.manager]
      .map((user) => user.email)
      .join(', ')}`,
  );
}

const prisma = createPrismaClient();
const command = process.argv[2];

try {
  if (command === 'seed') await seed(prisma);
  else if (command === 'cleanup') await cleanup(prisma);
  else throw new Error('Usage: fixtures.ts seed|cleanup');
} finally {
  await prisma.$disconnect();
}
