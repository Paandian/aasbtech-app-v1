declare global {
  namespace Express {
    interface Request {
      /** Set by http/request-id.ts. Present on every request that reaches a handler. */
      requestId: string;
    }
  }
}

export {};
