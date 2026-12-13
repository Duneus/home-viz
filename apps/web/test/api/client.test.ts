import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiError, api, describeError, isServerUnreachable } from '../../src/api/client';

function mockFetch(impl: typeof fetch) {
  vi.stubGlobal('fetch', vi.fn(impl));
  return fetch as unknown as ReturnType<typeof vi.fn>;
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('api client', () => {
  it('sends JSON bodies and returns parsed JSON', async () => {
    const f = mockFetch(async () => json({ ok: true }));
    const out = await api.post<{ ok: boolean }>('/api/projects', { name: 'A' });
    expect(out).toEqual({ ok: true });
    const [path, init] = f.mock.calls[0] as [string, RequestInit];
    expect(path).toBe('/api/projects');
    expect(init.method).toBe('POST');
    expect(init.body).toBe('{"name":"A"}');
    expect((init.headers as Record<string, string>)['Content-Type']).toBe('application/json');
  });

  it('sends keepalive only when asked, so a page-hide flush can outlive the page', async () => {
    const f = mockFetch(async () => json({}));
    await api.put('/api/settings', { a: 1 }, { keepalive: true });
    await api.put('/api/settings', { a: 2 });
    expect((f.mock.calls[0] as [string, RequestInit])[1].keepalive).toBe(true);
    expect((f.mock.calls[1] as [string, RequestInit])[1].keepalive).toBeUndefined();
  });

  it('passes FormData through without a JSON content type', async () => {
    const f = mockFetch(async () => json({}, 201));
    const form = new FormData();
    form.append('meta', '{}');
    await api.post('/api/projects/x/plan', form);
    const init = f.mock.calls[0]?.[1] as RequestInit;
    expect(init.body).toBe(form);
    expect((init.headers as Record<string, string>)['Content-Type']).toBeUndefined();
  });

  it('resolves 204 to undefined', async () => {
    mockFetch(async () => new Response(null, { status: 204 }));
    await expect(api.delete('/api/projects/x')).resolves.toBeUndefined();
  });

  it('turns the server error body into an ApiError', async () => {
    mockFetch(async () =>
      json({ error: { code: 'NOT_FOUND', message: 'No such project', details: { id: 'x' } } }, 404),
    );
    const err = await api.get('/api/projects/x').catch((e) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect(err).toMatchObject({
      kind: 'http',
      status: 404,
      code: 'NOT_FOUND',
      message: 'No such project',
      details: { id: 'x' },
      isNotFound: true,
      isUnreachable: false,
    });
    expect(isServerUnreachable(err)).toBe(false);
  });

  it('falls back to a generic message for a non-JSON error page', async () => {
    mockFetch(async () => new Response('<html>Bad gateway</html>', { status: 502, statusText: 'Bad Gateway' }));
    const err = (await api.get('/api/health').catch((e) => e)) as ApiError;
    expect(err.kind).toBe('http');
    expect(err.status).toBe(502);
    expect(err.code).toBeNull();
    expect(err.message).toContain('502');
  });

  it('reports a refused connection as unreachable', async () => {
    mockFetch(async () => {
      throw new TypeError('Failed to fetch');
    });
    const err = await api.get('/api/health').catch((e) => e);
    expect(err).toMatchObject({ kind: 'network', isUnreachable: true });
    expect(isServerUnreachable(err)).toBe(true);
    expect(describeError(err)).toBe("Can't reach the local server.");
  });

  it('aborts after the timeout and reports it as unreachable', async () => {
    vi.useFakeTimers();
    mockFetch(
      (_path, init) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')));
        }),
    );
    const pending = api.get('/api/health', { timeoutMs: 500 }).catch((e) => e);
    await vi.advanceTimersByTimeAsync(501);
    const err = await pending;
    expect(err).toMatchObject({ kind: 'timeout', isUnreachable: true });
  });

  it('distinguishes the caller cancelling from a timeout', async () => {
    mockFetch(
      (_path, init) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')));
        }),
    );
    const controller = new AbortController();
    const pending = api.get('/api/health', { signal: controller.signal }).catch((e) => e);
    controller.abort();
    const err = await pending;
    expect(err).toMatchObject({ kind: 'aborted', isUnreachable: false });
  });

  it('describeError keeps server messages and handles unknown values', () => {
    expect(describeError(new ApiError('http', 'Name too long', 400, 'VALIDATION_FAILED'))).toBe('Name too long');
    expect(describeError(new Error('boom'))).toBe('boom');
    expect(describeError('weird')).toBe('Something went wrong.');
  });
});
