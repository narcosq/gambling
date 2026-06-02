/* ============================================================
   AURUM — low-level typed fetch client.
   - Base URL from env.
   - Attaches the in-memory JWT.
   - Silent refresh on 401 (single-flight), then retries once.
   - Attaches Idempotency-Key on mutating requests.
   - Maps RFC7807 problem details to ApiError.
   ============================================================ */
import { API_URL } from './config';
import { ApiError } from './errors';
import { sessionTokens } from '@/store/sessionStore';
import type { AuthResponse, ProblemDetail } from './types';

export interface RequestOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'DELETE';
  body?: unknown;
  idempotencyKey?: string;
  /** Skip the auth header + refresh flow (used by auth endpoints). */
  noAuth?: boolean;
  signal?: AbortSignal;
}

let refreshInFlight: Promise<boolean> | null = null;

async function attemptRefresh(): Promise<boolean> {
  const refresh = sessionTokens.refresh;
  if (!refresh) return false;
  if (!refreshInFlight) {
    refreshInFlight = (async () => {
      try {
        const res = await fetch(`${API_URL}/api/auth/refresh`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ refresh_token: refresh }),
        });
        if (!res.ok) return false;
        const data = (await res.json()) as AuthResponse;
        sessionTokens.set(data.access_token, data.refresh_token);
        return true;
      } catch {
        return false;
      } finally {
        refreshInFlight = null;
      }
    })();
  }
  return refreshInFlight;
}

function genIdempotencyKey(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return crypto.randomUUID();
  return `idem-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

async function parseProblem(res: Response): Promise<ProblemDetail> {
  try {
    const data = (await res.json()) as ProblemDetail;
    return typeof data === 'object' && data !== null ? data : { status: res.status };
  } catch {
    return { status: res.status, title: res.statusText };
  }
}

export async function request<T>(path: string, opts: RequestOptions = {}): Promise<T> {
  const method = opts.method ?? 'GET';
  const doFetch = async (): Promise<Response> => {
    const headers: Record<string, string> = {};
    if (opts.body !== undefined) headers['Content-Type'] = 'application/json';
    if (!opts.noAuth && sessionTokens.access) {
      headers['Authorization'] = `Bearer ${sessionTokens.access}`;
    }
    if (method !== 'GET') {
      headers['Idempotency-Key'] = opts.idempotencyKey ?? genIdempotencyKey();
    }
    const fetchInit: RequestInit = { method, headers };
    if (opts.body !== undefined) fetchInit.body = JSON.stringify(opts.body);
    if (opts.signal) fetchInit.signal = opts.signal;
    return fetch(`${API_URL}${path}`, fetchInit);
  };

  let res = await doFetch();

  if (res.status === 401 && !opts.noAuth) {
    const refreshed = await attemptRefresh();
    if (refreshed) {
      res = await doFetch();
    } else {
      sessionTokens.clear();
    }
  }

  if (!res.ok) {
    throw new ApiError(res.status, await parseProblem(res));
  }

  if (res.status === 204) return undefined as T;
  const text = await res.text();
  return (text ? JSON.parse(text) : undefined) as T;
}
