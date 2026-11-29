import { ReportCodeSchema, ReportQuerySchema } from '@aasb/contracts';
import { Router } from 'express';

import { requirePermission } from '../auth/require-permission.js';
import { fileDisposition } from '../documents/file.js';
import { AppError } from '../http/errors.js';

import type { ReportService } from './service.js';

/**
 * Compliance report catalogue and one route pair per report: the JSON table and the V3 Excel download. The catalogue
 * only lists implemented reports, so a bookmark to a future code returns 404 instead of an empty table.
 */
export function reportRouter(service: ReportService): Router {
  const router = Router();

  router.get('/', requirePermission('report.view'), (req, res) => {
    if (!req.auth) throw AppError.unauthenticated();
    res.json(service.catalogue());
  });

  router.get('/:code/export.xlsx', requirePermission('report.export'), async (req, res) => {
    const auth = req.auth;
    if (!auth) throw AppError.unauthenticated();

    const code = ReportCodeSchema.safeParse(req.params['code']);
    if (!code.success) throw AppError.notFound('Report not found');
    const query = ReportQuerySchema.parse(req.query);

    const file = await service.exportXlsx(auth, code.data, query);
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', fileDisposition(file.filename));
    res.send(file.buffer);
  });

  router.get('/:code', requirePermission('report.view'), async (req, res) => {
    const auth = req.auth;
    if (!auth) throw AppError.unauthenticated();

    const code = ReportCodeSchema.safeParse(req.params['code']);
    if (!code.success) throw AppError.notFound('Report not found');
    const query = ReportQuerySchema.parse(req.query);

    res.json(await service.run(auth, code.data, query));
  });

  return router;
}
