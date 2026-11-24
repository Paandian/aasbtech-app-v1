import type { AuthContext } from '../auth/context.js';

declare global {
  namespace Express {
    interface Request {
      /** Set by http/request-id.ts. Present on every request that reaches a handler. */
      requestId: string;
      /** Set by auth/authenticate.ts. Absent on unauthenticated routes (sign-in, health). */
      auth?: AuthContext;
    }
  }
}

export {};
