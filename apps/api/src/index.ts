/**
 * API entrypoint placeholder.
 *
 * P3-09 replaces this with the Express 5 app: error envelope, request id, pino, /healthz, /readyz.
 * The process split (api | worker) is decided in to-be/01; this file will read it from the entry argument.
 */
import { CONTRACTS_VERSION } from '@aasb/contracts';

export const API_VERSION = `0.0.0+contracts.${CONTRACTS_VERSION}`;
