import { createHash } from 'node:crypto';

import { recordAudit } from '../auth/audit.js';
import { cleanName } from '../documents/file.js';
import { AppError } from '../http/errors.js';

import type { AuditEvent } from '../auth/audit.js';
import type { AuthContext } from '../auth/context.js';
import type { PrismaClient } from '../generated/prisma/client.js';
import type { DocumentStorage, StorageRead } from '../storage/storage.js';
import type { AccountProfile, AccountProfileUpdate } from '@aasb/contracts';
import type { Logger } from 'pino';

export const PROFILE_PHOTO_MAX_BYTES = 2 * 1024 * 1024;

const PHOTO_MIME: Record<string, string> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  jfif: 'image/jpeg',
  png: 'image/png',
  gif: 'image/gif',
  webp: 'image/webp',
  bmp: 'image/bmp',
  tif: 'image/tiff',
  tiff: 'image/tiff',
};

const PHOTO_EXTENSIONS = new Set(Object.keys(PHOTO_MIME));

export type AccountRequestContext = {
  ip: string | undefined;
  user_agent: string | undefined;
};

export type ProfilePhotoRead = StorageRead & { mime_type: string };

export type AccountProfileService = {
  get(auth: AuthContext): Promise<AccountProfile>;
  update(auth: AuthContext, input: AccountProfileUpdate, context: AccountRequestContext): Promise<AccountProfile>;
  uploadPhoto(
    auth: AuthContext,
    file: { originalname: string; mimetype: string; size: number; buffer: Buffer },
    context: AccountRequestContext,
  ): Promise<AccountProfile>;
  removePhoto(auth: AuthContext, context: AccountRequestContext): Promise<AccountProfile>;
  readPhoto(auth: AuthContext): Promise<ProfilePhotoRead | null>;
};

function photoExtension(name: string): string | null {
  const extension = cleanName(name).split('.').pop()?.toLowerCase() ?? '';
  return PHOTO_EXTENSIONS.has(extension) ? extension : null;
}

function photoMime(key: string): string {
  const extension = key.split('.').pop()?.toLowerCase() ?? '';
  return PHOTO_MIME[extension] ?? 'application/octet-stream';
}

/** The caller id always comes from the token; no method accepts a target user id. */
export function createAccountProfileService(
  prisma: PrismaClient,
  storage: DocumentStorage,
  logger: Logger,
): AccountProfileService {
  const profileSelect = {
    id: true,
    username: true,
    full_name: true,
    email: true,
    phone: true,
    position: true,
    employee_id: true,
    user_code: true,
    address: true,
    emergency_contact_name: true,
    emergency_contact_phone: true,
    photo_key: true,
    nric_enc: true,
    mfa_enabled: true,
    tat_alerts_on_login: true,
    user_roles: { select: { role: { select: { code: true } } } },
    user_branches: { select: { branch: { select: { id: true, code: true, name: true } } } },
    user_departments: { select: { department: { select: { id: true, code: true, name: true } } } },
  } as const;

  type ProfileRow = NonNullable<Awaited<ReturnType<typeof fetchProfile>>>;

  async function fetchProfile(auth: AuthContext) {
    return prisma.user.findFirst({
      where: { id: auth.user_id, tenant_id: auth.tenant_id, deleted_at: null },
      select: profileSelect,
    });
  }

  function toProfile(row: NonNullable<ProfileRow>): AccountProfile {
    return {
      id: Number(row.id),
      username: row.username,
      full_name: row.full_name,
      email: row.email,
      phone: row.phone,
      position: row.position,
      employee_id: row.employee_id,
      user_code: row.user_code,
      address: row.address,
      emergency_contact_name: row.emergency_contact_name,
      emergency_contact_phone: row.emergency_contact_phone,
      roles: row.user_roles.map((entry) => entry.role.code as AccountProfile['roles'][number]),
      branches: row.user_branches.map((entry) => ({
        id: Number(entry.branch.id),
        code: entry.branch.code,
        name: entry.branch.name,
      })),
      departments: row.user_departments.map((entry) => ({
        id: Number(entry.department.id),
        code: entry.department.code,
        name: entry.department.name,
      })),
      photo_key: row.photo_key,
      nric_on_file: row.nric_enc !== null,
      mfa_enabled: row.mfa_enabled,
      tat_alerts_on_login: row.tat_alerts_on_login,
    };
  }

  async function audit(auth: AuthContext, event: Omit<AuditEvent, 'tenant_id' | 'actor_user_id'>): Promise<void> {
    await recordAudit(prisma, logger, {
      tenant_id: auth.tenant_id,
      actor_user_id: auth.user_id,
      ...event,
    });
  }

  return {
    async get(auth) {
      const row = await fetchProfile(auth);
      if (!row) throw AppError.notFound('Profile not found');
      return toProfile(row);
    },

    async update(auth, input, context) {
      const data: Record<string, string | boolean | null> = {};
      if (input.full_name !== undefined) data['full_name'] = input.full_name;
      if (input.phone !== undefined) data['phone'] = input.phone;
      if (input.address !== undefined) data['address'] = input.address;
      if (input.emergency_contact_name !== undefined) data['emergency_contact_name'] = input.emergency_contact_name;
      if (input.emergency_contact_phone !== undefined) {
        data['emergency_contact_phone'] = input.emergency_contact_phone;
      }
      if (input.tat_alerts_on_login !== undefined) data['tat_alerts_on_login'] = input.tat_alerts_on_login;
      if (Object.keys(data).length === 0) throw AppError.businessRule('No profile fields to update');

      const row = await prisma.user.update({
        where: { id: auth.user_id },
        data,
        select: profileSelect,
      });
      await audit(auth, {
        action: 'AUTH_PROFILE_UPDATED',
        entity_id: auth.user_id,
        ip: context.ip,
        user_agent: context.user_agent,
        after: Object.fromEntries(Object.entries(data).map(([key, value]) => [key, value])),
      });
      return toProfile(row);
    },

    async uploadPhoto(auth, file, context) {
      if (file.size > PROFILE_PHOTO_MAX_BYTES) {
        throw new AppError('INVALID_REQUEST', 'The profile photo must be 2 MB or smaller.');
      }
      const extension = photoExtension(file.originalname);
      const mime = PHOTO_MIME[extension ?? ''];
      if (
        !extension ||
        !mime ||
        !file.mimetype.toLowerCase().startsWith('image/') ||
        file.mimetype === 'image/svg+xml'
      ) {
        throw new AppError('INVALID_REQUEST', 'Choose a JPG, PNG, GIF, WebP, BMP or TIFF image.');
      }

      const current = await prisma.user.findFirst({
        where: { id: auth.user_id, tenant_id: auth.tenant_id, deleted_at: null },
        select: { photo_key: true },
      });
      if (!current) throw AppError.notFound('Profile not found');

      const sha256 = createHash('sha256').update(file.buffer).digest('hex');
      const storageKey = `profiles/${String(auth.user_id)}/${sha256}.${extension}`;
      await storage.write(storageKey, file.buffer);

      const row = await prisma.user.update({
        where: { id: auth.user_id },
        data: { photo_key: storageKey },
        select: profileSelect,
      });

      if (current.photo_key && current.photo_key !== storageKey) {
        await storage.delete(current.photo_key).catch((error: unknown) => {
          logger.warn({ err: error, storage_key: current.photo_key }, 'could not delete the previous profile photo');
        });
      }

      await audit(auth, {
        action: 'AUTH_PHOTO_CHANGED',
        entity_id: auth.user_id,
        ip: context.ip,
        user_agent: context.user_agent,
        after: { photo_key: storageKey, size_bytes: file.size },
      });
      return toProfile(row);
    },

    async removePhoto(auth, context) {
      const current = await prisma.user.findFirst({
        where: { id: auth.user_id, tenant_id: auth.tenant_id, deleted_at: null },
        select: { photo_key: true },
      });
      if (!current) throw AppError.notFound('Profile not found');

      const row = await prisma.user.update({
        where: { id: auth.user_id },
        data: { photo_key: null },
        select: profileSelect,
      });

      if (current.photo_key) {
        await storage.delete(current.photo_key).catch((error: unknown) => {
          logger.warn({ err: error, storage_key: current.photo_key }, 'could not delete the profile photo');
        });
      }

      await audit(auth, {
        action: 'AUTH_PHOTO_REMOVED',
        entity_id: auth.user_id,
        ip: context.ip,
        user_agent: context.user_agent,
      });
      return toProfile(row);
    },

    async readPhoto(auth) {
      const row = await prisma.user.findFirst({
        where: { id: auth.user_id, tenant_id: auth.tenant_id, deleted_at: null },
        select: { photo_key: true },
      });
      if (!row?.photo_key) return null;

      const read = await storage.read(row.photo_key);
      if (!read) return null;
      return { ...read, mime_type: photoMime(row.photo_key) };
    },
  };
}
