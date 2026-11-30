import { AccountProfileUpdateSchema } from '@aasb/contracts';
import { Router } from 'express';
import multer from 'multer';

import { AppError } from '../http/errors.js';

import { PROFILE_PHOTO_MAX_BYTES } from './profile.js';

import type { AuthContext } from '../auth/context.js';
import type { AccountProfileService } from './profile.js';
import type { NextFunction, Request, Response } from 'express';

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: PROFILE_PHOTO_MAX_BYTES, files: 1 } });

function uploadError(error: unknown, _req: Request, _res: Response, next: NextFunction): void {
  if (error instanceof multer.MulterError && error.code === 'LIMIT_FILE_SIZE') {
    next(new AppError('INVALID_REQUEST', 'The profile photo must be 2 MB or smaller.'));
    return;
  }
  next(error instanceof Error ? new AppError('INVALID_REQUEST', error.message) : error);
}

function requireAuth(req: Request): AuthContext {
  if (!req.auth) throw AppError.unauthenticated();
  return req.auth;
}

function context(req: Request) {
  return { ip: req.ip, user_agent: req.get('user-agent') };
}

/** The signed-in user's own profile and avatar. The caller id is only ever the token's user id. */
export function accountProfileRouter(service: AccountProfileService): Router {
  const router = Router();

  router.get('/profile', async (req, res) => {
    res.json({ data: await service.get(requireAuth(req)) });
  });

  router.patch('/profile', async (req, res) => {
    const input = AccountProfileUpdateSchema.parse(req.body);
    res.json({ data: await service.update(requireAuth(req), input, context(req)) });
  });

  router.post('/photo', upload.single('file'), uploadError, async (req: Request, res: Response) => {
    if (!req.file) throw new AppError('INVALID_REQUEST', 'Choose an image to upload.');
    res.status(201).json({ data: await service.uploadPhoto(requireAuth(req), req.file, context(req)) });
  });

  router.delete('/photo', async (req, res) => {
    res.json({ data: await service.removePhoto(requireAuth(req), context(req)) });
  });

  router.get('/photo', async (req, res) => {
    const photo = await service.readPhoto(requireAuth(req));
    if (!photo) throw AppError.notFound('No profile photo');

    res.setHeader('Cache-Control', 'private, max-age=300');
    res.setHeader('Content-Type', photo.mime_type);
    if (photo.kind === 'redirect') {
      res.setHeader('X-Accel-Redirect', photo.header);
      res.status(200).end();
      return;
    }
    if (photo.size !== null) res.setHeader('Content-Length', String(photo.size));
    photo.stream.pipe(res);
  });

  return router;
}
