import { randomBytes } from 'node:crypto';

import { hashPassword } from '../../../apps/api/src/auth/password.js';
import { createSecretBox } from '../../../apps/api/src/crypto/secret-box.js';
import { addIssue, qualified, scalar } from '../db.js';
import { parseLocalDateTime, uniqueUsernames } from '../helpers.js';

import type { EtlConfig } from '../config.js';
import type { EtlConnection } from '../db.js';

type SourceUserRow = {
  id: number | bigint;
  username: string | null;
  fullname: string | null;
  email: string | null;
  password: string | null;
  active: number | null;
  nric: string | null;
  telnumber: string | null;
  position: string | null;
  empid: string | null;
  usercode: string | null;
  address: string | null;
  emcontactname: string | null;
  emcontactno: string | null;
  profile: string | null;
  lastSeen: string | null;
  createdAt: string;
  updatedAt: string;
};

/** Step 2: users and their access links. Passwords are copied verbatim (V3 bcrypt), NRIC is sealed, dates become UTC. */
export async function loadUsers(connection: EtlConnection, config: EtlConfig, tenantId: number): Promise<void> {
  const source = (table: string) => qualified(config.sourceSchema, table);
  const target = (table: string) => qualified(config.targetSchema, table);

  const users = (await connection.query<SourceUserRow[]>(
    `SELECT id, username, fullname, email, password, active, nric, telnumber, position, empid, usercode,
            address, emcontactname, emcontactno, profile, lastSeen, createdAt, updatedAt
     FROM ${source('users')}
     ORDER BY id`,
  )) as SourceUserRow[];

  const usernames = uniqueUsernames(users.map((user) => ({ id: user.id, username: user.username })));
  const emails = new Set<string>();
  const unusableHash = await hashPassword(randomBytes(32).toString('hex'));
  const secretBox = createSecretBox(config.encryptionKey);

  for (const user of users) {
    const id = BigInt(user.id);
    const name = usernames.get(id);
    if (!name) throw new Error(`username missing for user ${String(id)}`);

    // A trailing space is trimmed without an issue; a real case-insensitive collision is suffixed and recorded.
    if (name.collision) {
      await addIssue(connection, target, {
        sourceTable: 'users',
        sourceId: String(id),
        code: 'DUPLICATE',
        detail: `username ${JSON.stringify(user.username)} became ${JSON.stringify(name.username)}`,
        decision: 'SUFFIXED',
      });
    }

    const email = (user.email ?? '').trim() || null;
    if (email) {
      if (emails.has(email)) throw new Error(`duplicate email after trim: ${email} (user ${String(id)})`);
      emails.add(email);
    }

    const password = (user.password ?? '').trim();
    let passwordHash = password;
    if (!passwordHash) {
      passwordHash = unusableHash;
      await addIssue(connection, target, {
        sourceTable: 'users',
        sourceId: String(id),
        code: 'NULL_REQUIRED',
        detail: 'V3 user has no password hash; assigned an unusable hash. Password reset required.',
        decision: 'RESET_REQUIRED',
      });
    }

    const nric = (user.nric ?? '').trim();
    const nricEnc = nric.length > 0 ? secretBox.seal(nric, `nric:${String(id)}`) : null;
    const createdAt = parseLocalDateTime(user.createdAt, config.sourceOffset) ?? new Date();
    const updatedAt = parseLocalDateTime(user.updatedAt, config.sourceOffset) ?? createdAt;
    const lastSeenAt = parseLocalDateTime(user.lastSeen, config.sourceOffset);

    await connection.query(
      `INSERT INTO ${target('user')} (
         id, tenant_id, username, email, password_hash, full_name, nric_enc, phone, position, employee_id,
         user_code, address, emergency_contact_name, emergency_contact_phone, photo_key, is_active,
         last_seen_at, password_changed_at, mfa_enabled, mfa_secret_enc, failed_attempts, locked_until,
         created_at, updated_at, deleted_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, 0, NULL, 0, NULL, ?, ?, NULL)`,
      [
        id,
        tenantId,
        name.username,
        email,
        passwordHash,
        (user.fullname ?? '').trim() || name.username,
        nricEnc,
        (user.telnumber ?? '').trim() || null,
        (user.position ?? '').trim() || null,
        (user.empid ?? '').trim() || null,
        (user.usercode ?? '').trim() || null,
        (user.address ?? '').trim() || null,
        (user.emcontactname ?? '').trim() || null,
        (user.emcontactno ?? '').trim() || null,
        (user.profile ?? '').trim() || null,
        user.active === 1 ? 1 : 0,
        lastSeenAt,
        createdAt,
        updatedAt,
      ],
    );
  }

  const unknownRoles = (await connection.query<Array<{ value: string }>>(
    `SELECT DISTINCT r.roleCode AS value
     FROM ${source('user_roles')} ur
     JOIN ${source('roles')} r ON r.id = ur.roleId
     LEFT JOIN ${target('role')} tr
       ON tr.tenant_id = ? AND tr.code = r.roleCode COLLATE utf8mb4_0900_ai_ci
     WHERE tr.id IS NULL`,
    [tenantId],
  )) as Array<{ value: string }>;
  if (unknownRoles.length > 0) {
    throw new Error(`roles not seeded in target: ${unknownRoles.map((row) => row.value).join(', ')}`);
  }

  const roles = await connection.query(
    `INSERT INTO ${target('user_role')} (user_id, role_id)
     SELECT ur.userId, tr.id
     FROM ${source('user_roles')} ur
     JOIN ${source('roles')} r ON r.id = ur.roleId
     JOIN ${target('role')} tr
       ON tr.tenant_id = ? AND tr.code = r.roleCode COLLATE utf8mb4_0900_ai_ci`,
    [tenantId],
  );
  const expectedRoles = await scalar(connection, `SELECT COUNT(*) AS value FROM ${source('user_roles')}`);
  if (Number((roles as { affectedRows?: number }).affectedRows ?? 0) !== expectedRoles) {
    throw new Error(
      `user_role inserted ${String((roles as { affectedRows?: number }).affectedRows)} of ${String(expectedRoles)}`,
    );
  }

  const branches = await connection.query(
    `INSERT INTO ${target('user_branch')} (user_id, branch_id)
     SELECT ub.userId, ub.brId FROM ${source('user_branches')} ub`,
  );
  const expectedBranches = await scalar(connection, `SELECT COUNT(*) AS value FROM ${source('user_branches')}`);
  if (Number((branches as { affectedRows?: number }).affectedRows ?? 0) !== expectedBranches) {
    throw new Error(
      `user_branch inserted ${String((branches as { affectedRows?: number }).affectedRows)} of ${String(expectedBranches)}`,
    );
  }

  const departments = await connection.query(
    `INSERT INTO ${target('user_department')} (user_id, department_id)
     SELECT ud.userId, ud.deptId FROM ${source('user_depts')} ud`,
  );
  const expectedDepartments = await scalar(connection, `SELECT COUNT(*) AS value FROM ${source('user_depts')}`);
  if (Number((departments as { affectedRows?: number }).affectedRows ?? 0) !== expectedDepartments) {
    throw new Error(
      `user_department inserted ${String((departments as { affectedRows?: number }).affectedRows)} of ${String(expectedDepartments)}`,
    );
  }

  console.log(
    `users loaded: ${String(users.length)} users, ${String(expectedRoles)} roles, ${String(expectedBranches)} branches, ${String(expectedDepartments)} departments`,
  );
}
