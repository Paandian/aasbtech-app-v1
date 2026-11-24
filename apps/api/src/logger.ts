import pino from 'pino';

import { env } from './config.js';

/**
 * JSON to stdout, rotated by PM2, no PII. Authorization and cookie headers are removed rather than masked, so a token
 * can never appear in a log line (srs/to-be/01 "Logs").
 */
export const logger = pino({
  level: env.LOG_LEVEL,
  base: { service: 'aasb-api', env: env.NODE_ENV },
  redact: {
    paths: ['req.headers.authorization', 'req.headers.cookie', 'res.headers["set-cookie"]'],
    remove: true,
  },
});
