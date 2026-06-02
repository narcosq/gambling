/* ============================================================
   AURUM — low-level fetch client (http.ts) + realClient wiring.
   Covers, with a mocked global.fetch:
   - JWT in-memory storage (Authorization header from sessionStore).
   - Silent 401 → refresh → retry once (single-flight under concurrency).
   - Idempotency-Key attached on mutations, never on GET.
   - RFC7807 problem details mapped onto a typed ApiError.
   ============================================================ */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { request } from '../http';
import { realClient } from '../realClient';
import { ApiError } from '../errors';
import { sessionTokens, useSessionStore } from '@/store/sessionStore';
import { API_URL } from '../config';

/** Minimal Response stub matching the bits http.ts reads. */
function jsonResponse(
  status: number,
  body: unknown,
  init: { contentType?: string } = {},
): Response {
  const text = typeof body === 'string' ? body : JSON.stringify(body);
  return {
    ok: status >= 200 && status < 300,
    status,
    statusText: `status ${status}`,
    json: async () => (typeof body === 'string' ? JSON.parse(body) : body),
    text: async () => text,
    headers: { get: () => init.contentType ?? 'application/json' },
  } as unknown as Response;
}

function noBodyResponse(status: number): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    statusText: `status ${status}`,
    json: async () => ({}),
    text: async () => '',
    headers: { get: () => null },
  } as unknown as Response;
}

type FetchMock = ReturnType<typeof vi.fn>;
let fetchMock: FetchMock;

beforeEach(() => {
  fetchMock = vi.fn();
  vi.stubGlobal('fetch', fetchMock);
  useSessionStore.getState().clear();
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** Pull the RequestInit passed to fetch on a given call. */
function initAt(call: number): RequestInit {
  return fetchMock.mock.calls[call][1] as RequestInit;
}
function headersAt(call: number): Record<string, string> {
  return (initAt(call).headers ?? {}) as Record<string, string>;
}

describe('http: JWT in-memory storage', () => {
  it('attaches the in-memory access token as a Bearer header', async () => {
    sessionTokens.set('access-abc', 'refresh-xyz');
    fetchMock.mockResolvedValueOnce(jsonResponse(200, { ok: true }));
    await request('/api/me');
    expect(headersAt(0)['Authorization']).toBe('Bearer access-abc');
  });

  it('omits the auth header when no token is stored', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse(200, { ok: true }));
    await request('/api/me');
    expect(headersAt(0)['Authorization']).toBeUndefined();
  });

  it('never persists tokens to localStorage (memory only)', async () => {
    sessionTokens.set('access-abc', 'refresh-xyz');
    expect(localStorage.getItem('accessToken')).toBeNull();
    expect(JSON.stringify(localStorage)).not.toContain('access-abc');
  });

  it('skips the auth header for noAuth requests (auth endpoints)', async () => {
    sessionTokens.set('access-abc', 'refresh-xyz');
    fetchMock.mockResolvedValueOnce(jsonResponse(200, { access_token: 'a', refresh_token: 'b' }));
    await request('/api/auth/telegram', { method: 'POST', body: {}, noAuth: true });
    expect(headersAt(0)['Authorization']).toBeUndefined();
  });
});

describe('http: Idempotency-Key on mutations', () => {
  it('adds an Idempotency-Key on POST and a JSON content type with a body', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse(200, { ok: true }));
    await request('/api/x', { method: 'POST', body: { a: 1 } });
    const h = headersAt(0);
    expect(h['Idempotency-Key']).toMatch(/.+/);
    expect(h['Content-Type']).toBe('application/json');
    expect(initAt(0).body).toBe(JSON.stringify({ a: 1 }));
  });

  it('honours an explicit idempotencyKey', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse(200, { ok: true }));
    await request('/api/x', { method: 'POST', body: {}, idempotencyKey: 'fixed-key-1' });
    expect(headersAt(0)['Idempotency-Key']).toBe('fixed-key-1');
  });

  it('does NOT add an Idempotency-Key on GET', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse(200, { ok: true }));
    await request('/api/x');
    expect(headersAt(0)['Idempotency-Key']).toBeUndefined();
  });

  it('adds an Idempotency-Key on DELETE too', async () => {
    fetchMock.mockResolvedValueOnce(noBodyResponse(204));
    await request('/api/x/1', { method: 'DELETE' });
    expect(headersAt(0)['Idempotency-Key']).toMatch(/.+/);
  });
});

describe('http: silent 401 refresh + retry (single-flight)', () => {
  it('refreshes once on 401, then retries the original request with the new token', async () => {
    sessionTokens.set('stale-access', 'good-refresh');
    fetchMock
      // 1) original request → 401
      .mockResolvedValueOnce(jsonResponse(401, { title: 'expired' }))
      // 2) refresh → new tokens
      .mockResolvedValueOnce(jsonResponse(200, { access_token: 'fresh-access', refresh_token: 'fresh-refresh' }))
      // 3) retried original → 200
      .mockResolvedValueOnce(jsonResponse(200, { value: 42 }));

    const out = await request<{ value: number }>('/api/me');
    expect(out.value).toBe(42);
    expect(fetchMock).toHaveBeenCalledTimes(3);

    // The refresh hit the refresh endpoint with the stored refresh token.
    expect(fetchMock.mock.calls[1][0]).toBe(`${API_URL}/api/auth/refresh`);
    expect(initAt(1).body).toBe(JSON.stringify({ refresh_token: 'good-refresh' }));

    // The retry carried the freshly-minted access token, and the store updated.
    expect(headersAt(2)['Authorization']).toBe('Bearer fresh-access');
    expect(sessionTokens.access).toBe('fresh-access');
    expect(sessionTokens.refresh).toBe('fresh-refresh');
  });

  it('clears the session when there is no refresh token to use', async () => {
    useSessionStore.getState().setTokens('stale-access', '');
    // sessionStore stores '' as falsy refresh; clear it explicitly to simulate "no refresh".
    fetchMock.mockResolvedValueOnce(jsonResponse(401, { title: 'expired' }));
    await expect(request('/api/me')).rejects.toBeInstanceOf(ApiError);
    expect(fetchMock).toHaveBeenCalledTimes(1); // no refresh attempt without a refresh token
    expect(sessionTokens.access).toBeNull();
  });

  it('clears the session when the refresh itself fails', async () => {
    sessionTokens.set('stale-access', 'bad-refresh');
    fetchMock
      .mockResolvedValueOnce(jsonResponse(401, { title: 'expired' }))
      .mockResolvedValueOnce(jsonResponse(403, { title: 'refresh rejected' }));
    await expect(request('/api/me')).rejects.toBeInstanceOf(ApiError);
    expect(sessionTokens.access).toBeNull();
    expect(sessionTokens.refresh).toBeNull();
  });

  it('coalesces concurrent 401s into a single refresh (single-flight)', async () => {
    sessionTokens.set('stale-access', 'good-refresh');

    let refreshCalls = 0;
    fetchMock.mockImplementation((url: string, init?: RequestInit) => {
      if (url === `${API_URL}/api/auth/refresh`) {
        refreshCalls++;
        // Resolve on a microtask so both in-flight callers share this promise.
        return Promise.resolve(
          jsonResponse(200, { access_token: 'fresh-access', refresh_token: 'fresh-refresh' }),
        );
      }
      const auth = ((init?.headers ?? {}) as Record<string, string>)['Authorization'];
      if (auth === 'Bearer stale-access') return Promise.resolve(jsonResponse(401, { title: 'expired' }));
      return Promise.resolve(jsonResponse(200, { ok: true }));
    });

    const [a, b] = await Promise.all([
      request<{ ok: boolean }>('/api/a'),
      request<{ ok: boolean }>('/api/b'),
    ]);
    expect(a.ok).toBe(true);
    expect(b.ok).toBe(true);
    // Both 401s shared ONE refresh round-trip.
    expect(refreshCalls).toBe(1);
  });
});

describe('http: RFC7807 → ApiError mapping', () => {
  it('maps a problem+json body onto a typed ApiError with a toast message', async () => {
    sessionTokens.set('access', 'refresh');
    fetchMock.mockResolvedValueOnce(
      jsonResponse(422, {
        type: 'https://aurum/errors/validation',
        title: 'Validation failed',
        detail: 'amount must be positive',
        status: 422,
      }),
    );
    const err = await request('/api/x', { method: 'POST', body: {} }).catch((e) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect((err as ApiError).status).toBe(422);
    expect((err as ApiError).toastMessage).toBe('amount must be positive');
    expect((err as ApiError).problem.title).toBe('Validation failed');
    expect((err as ApiError).isAuth).toBe(false);
  });

  it('falls back to status text when the error body is not JSON', async () => {
    fetchMock.mockResolvedValueOnce({
      ok: false,
      status: 500,
      statusText: 'Internal Server Error',
      json: async () => {
        throw new Error('not json');
      },
      text: async () => 'oops',
      headers: { get: () => 'text/html' },
    } as unknown as Response);
    const err = await request('/api/x').catch((e) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect((err as ApiError).status).toBe(500);
    expect((err as ApiError).toastMessage).toBe('Internal Server Error');
  });

  it('flags 401 errors via isAuth', async () => {
    // No refresh token → 401 surfaces directly as an ApiError.
    fetchMock.mockResolvedValueOnce(jsonResponse(401, { title: 'unauthorized' }));
    const err = await request('/api/me').catch((e) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect((err as ApiError).isAuth).toBe(true);
  });
});

describe('realClient: wire mapping over the mocked transport', () => {
  beforeEach(() => sessionTokens.set('access', 'refresh'));

  it('authTelegram posts init_data without auth and returns tokens', async () => {
    fetchMock.mockResolvedValueOnce(
      jsonResponse(200, {
        access_token: 'a',
        refresh_token: 'r',
        user: { id: 1, username: 'u' },
      }),
    );
    const res = await realClient.authTelegram('tg-init-data');
    expect(res.access_token).toBe('a');
    expect(fetchMock.mock.calls[0][0]).toBe(`${API_URL}/api/auth/telegram`);
    expect(initAt(0).body).toBe(JSON.stringify({ init_data: 'tg-init-data' }));
    expect(headersAt(0)['Authorization']).toBeUndefined();
  });

  it('maps the mines wire shape onto MinesRoundState', async () => {
    fetchMock.mockResolvedValueOnce(
      jsonResponse(200, {
        round_id: 77,
        revealed: [3, 8],
        is_mine: {},
        picks: 2,
        current_multiplier: '1.4400',
        next_multiplier: '1.6900',
        bet_amount: '10',
        status: 'active',
        mine_positions: null,
        payout: null,
        balance: '990.00',
      }),
    );
    const state = await realClient.openMines({ amount: '10', mines: 3 });
    expect(state.round_id).toBe('77');
    expect(state.active).toBe(true);
    expect(state.picks).toEqual([3, 8]);
    expect(state.multiplier).toBe('1.4400');
    expect(state.balance).toBe('990.00');
  });

  it('sends an explicit idempotency key in the withdraw body and header', async () => {
    fetchMock.mockResolvedValueOnce(
      jsonResponse(200, {
        id: 5,
        status: 'pending',
        amount: '20',
        fee: '1',
        receive: '19',
        balance: '480.00',
        review: false,
      }),
    );
    const res = await realClient.withdraw({
      to_address: 'EQDest',
      amount: '20',
      idempotency_key: 'wd-key-1',
    });
    expect(res.id).toBe('5');
    expect(headersAt(0)['Idempotency-Key']).toBe('wd-key-1');
    const body = JSON.parse(initAt(0).body as string) as Record<string, unknown>;
    expect(body.idempotency_key).toBe('wd-key-1');
    expect(body.to_address).toBe('EQDest');
  });

  it('flattens the transactions envelope into a page', async () => {
    fetchMock.mockResolvedValueOnce(
      jsonResponse(200, {
        transactions: [
          {
            id: 1,
            kind: 'withdrawal',
            amount: '-20',
            fee: '1',
            status: 'pending',
            confirmations: 3,
            confirmations_required: 32,
            address: 'EQx',
            tx_hash: null,
            created_at: new Date().toISOString(),
          },
        ],
      }),
    );
    const page = await realClient.transactions();
    expect(page.items).toHaveLength(1);
    expect(page.items[0].type).toBe('withdraw');
    expect(page.items[0].confirmations).toBe('3/32');
    expect(page.next_cursor).toBeNull();
  });
});
