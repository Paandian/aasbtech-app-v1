import { randomUUID } from 'node:crypto';

import type { RequestHandler } from 'express';

/** An inbound id is accepted only if it looks like an id; this prevents log injection through a header. */
const SAFE_REQUEST_ID = /^[A-Za-z0-9_-]{8,64}$/;

/**
 * Every request gets an id, echoed in the error envelope and in every log line for it (srs/to-be/02 "Error envelope").
 * A caller-supplied id is honoured so a trace can span services.
 */
export const requestId: RequestHandler = (req, res, next) => {
  const inbound = req.header('x-request-id');
  const id = inbound && SAFE_REQUEST_ID.test(inbound) ? inbound : randomUUID();
  req.requestId = id;
  res.setHeader('x-request-id', id);
  next();
};
