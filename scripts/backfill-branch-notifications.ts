import 'dotenv/config';

import { createPrismaClient } from '../apps/api/src/db/prisma.js';

import type { Prisma } from '../apps/api/src/generated/prisma/client.js';

/**
 * One-time repair for branch handoffs created before `CASEFILE_BRANCH_ASSIGNED` existed. It writes BELL rows only,
 * never email, and skips a casefile/person pair that already has one. Run `--apply` to write; the default is a dry run.
 */
const prisma = createPrismaClient();
const apply = process.argv.includes('--apply');

const setting = await prisma.setting.findFirst({
  where: { key: 'notifications.enabled' },
  select: { value: true },
});
if (setting?.value === false) {
  console.log('notifications.enabled is off; nothing to do');
  process.exit(0);
}

const casefiles = await prisma.casefile.findMany({
  where: { phase: 'INTAKE', work_state: 'ASSIGNED', deleted_at: null },
  select: {
    id: true,
    tenant_id: true,
    branch_id: true,
    claim_no: true,
    reference_no: true,
  },
  orderBy: { id: 'asc' },
});
if (casefiles.length === 0) {
  console.log('no files are awaiting branch acceptance');
  process.exit(0);
}

const tenantIds = [...new Set(casefiles.map((casefile) => casefile.tenant_id))];
const branchIds = [
  ...new Set(casefiles.flatMap((casefile) => (casefile.branch_id === null ? [] : [casefile.branch_id]))),
];
const recipients = await prisma.user.findMany({
  where: {
    tenant_id: { in: tenantIds },
    is_active: true,
    deleted_at: null,
    user_branches: { some: { branch_id: { in: branchIds } } },
    user_roles: { some: { role: { code: { in: ['branchmanager', 'branchclerk'] } } } },
  },
  select: {
    id: true,
    tenant_id: true,
    username: true,
    user_branches: { select: { branch_id: true } },
  },
});

const existing = await prisma.notification.findMany({
  where: {
    user_id: { in: recipients.map((recipient) => recipient.id) },
    channel: 'BELL',
    template_code: 'CASEFILE_BRANCH_ASSIGNED',
  },
  select: { user_id: true, payload: true },
});
const seen = new Set<string>();
for (const row of existing) {
  const payload = row.payload as { casefile_id?: unknown } | null;
  if (typeof payload?.casefile_id === 'number') seen.add(`${String(row.user_id)}:${String(payload.casefile_id)}`);
}

const rows: Prisma.NotificationCreateManyInput[] = [];

for (const casefile of casefiles) {
  if (casefile.branch_id === null) continue;
  const reference = casefile.reference_no ?? casefile.claim_no ?? `#${String(casefile.id)}`;
  for (const recipient of recipients) {
    if (recipient.tenant_id !== casefile.tenant_id) continue;
    if (!recipient.user_branches.some((branch) => branch.branch_id === casefile.branch_id)) continue;
    const key = `${String(recipient.id)}:${String(casefile.id)}`;
    if (seen.has(key)) continue;
    rows.push({
      tenant_id: casefile.tenant_id,
      user_id: recipient.id,
      channel: 'BELL',
      template_code: 'CASEFILE_BRANCH_ASSIGNED',
      payload: {
        casefile_id: Number(casefile.id),
        reference_no: reference,
        branch_id: Number(casefile.branch_id),
        action: 'ASSIGN_BRANCH',
        phase: 'INTAKE',
        state: 'ASSIGNED',
        backfilled: true,
      },
      status: 'QUEUED',
    });
    seen.add(key);
  }
}

console.log({
  casefiles: casefiles.length,
  recipients: recipients.length,
  newBellRows: rows.length,
  apply,
});

if (apply && rows.length > 0) {
  await prisma.notification.createMany({ data: rows });
  console.log(`created ${String(rows.length)} bell rows`);
} else if (!apply && rows.length > 0) {
  console.log('dry run; pass --apply to write the rows');
}

await prisma.$disconnect();
