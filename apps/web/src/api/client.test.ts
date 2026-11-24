import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ApiError, apiFetch, getAccessToken, refreshAccessToken, setAccessToken } from './client';

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
}

let fetchMock: ReturnType<typeof vi.fn>;

beforeEach(() => {
  setAccessToken(null);
  fetchMock = vi.fn();
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
  setAccessToken(null);
});

describe('apiFetch', () => {
  it('sends the in-memory access token and the cookie', async () => {
    fetchMock.mockResolvedValueOnce(json({ ok: true }));
    setAccessToken('token-1');

    await expect(apiFetch<{ ok: boolean }>('/things')).resolves.toEqual({ ok: true });

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('/api/v1/things');
    expect(new Headers(init.headers).get('authorization')).toBe('Bearer token-1');
    expect(init.credentials).toBe('include');
  });

  it('refreshes once and retries the request after a 401', async () => {
    let protectedCalls = 0;

    fetchMock.mockImplementation(async (input: RequestInfo | URL) => {
      if (String(input).endsWith('/auth/refresh')) return json({ access_token: 'fresh-token' });
      protectedCalls += 1;
      return protectedCalls === 1
        ? json({ error: { code: 'UNAUTHENTICATED', message: 'expired' } }, 401)
        : json({ ok: true });
    });

    await expect(apiFetch<{ ok: boolean }>('/casefiles')).resolves.toEqual({ ok: true });

    expect(fetchMock).toHaveBeenCalledTimes(3);
    const [, retryInit] = fetchMock.mock.calls[2] as [string, RequestInit];
    expect(new Headers(retryInit.headers).get('authorization')).toBe('Bearer fresh-token');
  });

  it('does not refresh for a request that opted out', async () => {
    fetchMock.mockResolvedValueOnce(json({ error: { code: 'MFA_REQUIRED', message: 'code' } }, 401));

    const failure = await apiFetch('/auth/signin', { method: 'POST', body: {}, retry: false }).catch(
      (error: unknown) => error,
    );

    expect(failure).toBeInstanceOf(ApiError);
    expect((failure as ApiError).code).toBe('MFA_REQUIRED');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('turns the error envelope into an ApiError', async () => {
    fetchMock.mockResolvedValueOnce(
      json(
        {
          error: { code: 'FORBIDDEN', message: 'No', details: [{ field: 'casefile', issue: 'out of scope' }] },
          request_id: 'req-1',
        },
        403,
      ),
    );

    const failure = await apiFetch('/private').catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(ApiError);
    const apiError = failure as ApiError;
    expect(apiError.status).toBe(403);
    expect(apiError.code).toBe('FORBIDDEN');
    expect(apiError.requestId).toBe('req-1');
    expect(apiError.details).toEqual([{ field: 'casefile', issue: 'out of scope' }]);
  });

  it('falls back to the status for a non-JSON error', async () => {
    fetchMock.mockResolvedValueOnce(new Response('Bad gateway', { status: 502 }));

    const failure = (await apiFetch('/broken').catch((error: unknown) => error)) as ApiError;

    expect(failure.code).toBe('INTERNAL');
    expect(failure.message).toBe('Request failed (502)');
  });

  it('returns undefined for 204', async () => {
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 204 }));

    await expect(apiFetch<void>('/auth/logout', { method: 'POST', retry: false })).resolves.toBeUndefined();
  });
});

describe('refreshAccessToken', () => {
  it('shares one refresh between concurrent callers', async () => {
    let refreshes = 0;

    fetchMock.mockImplementation(async (input: RequestInfo | URL) => {
      if (String(input).endsWith('/auth/refresh')) {
        refreshes += 1;
        return json({ access_token: 'fresh-token' });
      }
      return json({}, 500);
    });

    const results = await Promise.all([refreshAccessToken(), refreshAccessToken()]);

    expect(results).toEqual([true, true]);
    expect(refreshes).toBe(1);
  });

  it('reports failure and drops the token when the cookie is gone', async () => {
    fetchMock.mockResolvedValueOnce(json({ error: { code: 'UNAUTHENTICATED', message: 'no' } }, 401));
    setAccessToken('stale');

    await expect(refreshAccessToken()).resolves.toBe(false);
    expect(getAccessToken()).toBeNull();
  });
});
