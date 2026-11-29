import type { ErrorCode, ErrorDetail } from '@aasb/contracts';

const API_BASE = (import.meta.env['VITE_API_URL'] as string | undefined) ?? '/api/v1';

/** A response the server described in the standard envelope. `code` is the stable thing to branch on. */
export class ApiError extends Error {
  readonly status: number;
  readonly code: ErrorCode;
  readonly details: ErrorDetail[] | undefined;
  readonly requestId: string | undefined;

  constructor(
    status: number,
    code: ErrorCode,
    message: string,
    details: ErrorDetail[] | undefined,
    requestId: string | undefined,
  ) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = details;
    this.requestId = requestId;
  }
}

export type ApiRequestOptions = {
  method?: string;
  body?: unknown;
  headers?: HeadersInit;
  signal?: AbortSignal;
  /** Set false for the auth endpoints, where a 401 is an answer, not an expired session. */
  retry?: boolean;
};

/**
 * The access token lives here and nowhere else — not in Pinia, not in storage. A reload starts with no token and gets
 * one back from the refresh cookie.
 */
let accessToken: string | null = null;
let refreshInFlight: Promise<boolean> | null = null;

export function setAccessToken(token: string | null): void {
  accessToken = token;
}

export function getAccessToken(): string | null {
  return accessToken;
}

async function requestRefresh(): Promise<boolean> {
  try {
    const response = await fetch(`${API_BASE}/auth/refresh`, { method: 'POST', credentials: 'include' });
    if (!response.ok) {
      accessToken = null;
      return false;
    }

    const body = (await response.json()) as { access_token?: unknown };
    if (typeof body.access_token !== 'string') {
      accessToken = null;
      return false;
    }

    accessToken = body.access_token;
    return true;
  } catch {
    accessToken = null;
    return false;
  }
}

/** One refresh at a time, however many requests hit a 401 together. */
export function refreshAccessToken(): Promise<boolean> {
  if (!refreshInFlight) {
    refreshInFlight = requestRefresh().finally(() => {
      refreshInFlight = null;
    });
  }
  return refreshInFlight;
}

async function toApiError(response: Response): Promise<ApiError> {
  let code: ErrorCode = 'INTERNAL';
  let message = `Request failed (${response.status})`;
  let details: ErrorDetail[] | undefined;
  let requestId: string | undefined;

  try {
    const body = (await response.json()) as {
      error?: { code?: unknown; message?: unknown; details?: unknown };
      request_id?: unknown;
    };

    if (typeof body.error?.code === 'string') code = body.error.code as ErrorCode;
    if (typeof body.error?.message === 'string') message = body.error.message;
    if (Array.isArray(body.error?.details)) details = body.error.details as ErrorDetail[];
    if (typeof body.request_id === 'string') requestId = body.request_id;
  } catch {
    // A proxy or a crash can return non-JSON; the status is still useful.
  }

  return new ApiError(response.status, code, message, details, requestId);
}

export async function apiFetch<T>(path: string, options: ApiRequestOptions = {}): Promise<T> {
  const headers = new Headers(options.headers);
  if (options.body !== undefined && !headers.has('content-type')) {
    headers.set('content-type', 'application/json');
  }
  if (accessToken) headers.set('authorization', `Bearer ${accessToken}`);

  const response = await fetch(`${API_BASE}${path}`, {
    method: options.method ?? 'GET',
    headers,
    credentials: 'include',
    ...(options.body === undefined ? {} : { body: JSON.stringify(options.body) }),
    ...(options.signal ? { signal: options.signal } : {}),
  });

  if (response.status === 401 && options.retry !== false && path !== '/auth/refresh') {
    if (await refreshAccessToken()) {
      return apiFetch<T>(path, { ...options, retry: false });
    }
  }

  if (!response.ok) throw await toApiError(response);
  if (response.status === 204) return undefined as T;

  return (await response.json()) as T;
}

/**
 * Binary download with the same auth and refresh behaviour as `apiFetch`. The access token lives in memory, so a plain
 * `<a href>` cannot authenticate; the file is fetched and handed to the browser as a blob.
 */
/** Multipart upload with the same auth/refresh behaviour. The browser sets the boundary; never set content-type here. */
export async function apiFetchForm<T>(path: string, form: FormData): Promise<T> {
  const send = async (): Promise<Response> =>
    fetch(`${API_BASE}${path}`, {
      method: 'POST',
      credentials: 'include',
      headers: accessToken ? { authorization: `Bearer ${accessToken}` } : {},
      body: form,
    });

  let response = await send();
  if (response.status === 401 && (await refreshAccessToken())) {
    response = await send();
  }

  if (!response.ok) throw await toApiError(response);
  return (await response.json()) as T;
}

export async function apiFetchBlob(path: string): Promise<Blob> {
  const send = async (): Promise<Response> =>
    fetch(`${API_BASE}${path}`, {
      credentials: 'include',
      headers: accessToken ? { authorization: `Bearer ${accessToken}` } : {},
    });

  let response = await send();
  if (response.status === 401 && (await refreshAccessToken())) {
    response = await send();
  }

  if (!response.ok) throw await toApiError(response);
  return response.blob();
}

/** A download plus the server's filename, so reports do not have to duplicate the V3 naming rules in the client. */
export async function apiFetchBlobWithName(path: string): Promise<{ blob: Blob; filename: string | null }> {
  const send = async (): Promise<Response> =>
    fetch(`${API_BASE}${path}`, {
      credentials: 'include',
      headers: accessToken ? { authorization: `Bearer ${accessToken}` } : {},
    });

  let response = await send();
  if (response.status === 401 && (await refreshAccessToken())) {
    response = await send();
  }

  if (!response.ok) throw await toApiError(response);
  const disposition = response.headers.get('content-disposition');
  let filename: string | null = null;
  if (disposition) {
    const utf8 = /filename\*=UTF-8''([^;]+)/i.exec(disposition);
    const plain = /filename="([^"]+)"/i.exec(disposition);
    filename = utf8?.[1] ? decodeURIComponent(utf8[1]) : (plain?.[1] ?? null);
  }
  return { blob: await response.blob(), filename };
}
