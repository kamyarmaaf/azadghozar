import { withRequestTimeout } from '@/lib/request-timeout';

const DEFAULT_API_BASE_URL = "http://localhost:8000/api/v1";

// Django exports use /api/v1 on the current host; standalone development may
// still point to a separate API. Keep the exported value absolute so pagination,
// media resolution and WebSockets all work with either configuration.
export const API_BASE_URL = new URL(
  process.env.NEXT_PUBLIC_API_BASE_URL || DEFAULT_API_BASE_URL,
  typeof window !== 'undefined' ? window.location.origin : DEFAULT_API_BASE_URL,
).toString().replace(/\/$/, "");

export function resolveMediaUrl(value: string | null | undefined): string {
  if (!value) return "";
  if (/^(?:https?:|blob:|data:)/.test(value)) return value;
  try {
    return new URL(value, new URL(API_BASE_URL).origin).toString();
  } catch {
    return value;
  }
}

const ACCESS_TOKEN_KEY = "azadgozar-access-token";
export const REFRESH_TOKEN_KEY = "azadgozar-refresh-token";

export interface AuthTokens {
  access: string;
  refresh: string;
}

export class ApiError extends Error {
  constructor(
    message: string,
    public readonly status: number,
    public readonly payload: unknown,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

function storageAvailable(): boolean {
  return typeof window !== "undefined";
}

export function getAccessToken(): string | null {
  return storageAvailable()
    ? window.localStorage.getItem(ACCESS_TOKEN_KEY)
    : null;
}

export function getRefreshToken(): string | null {
  return storageAvailable()
    ? window.localStorage.getItem(REFRESH_TOKEN_KEY)
    : null;
}

let authSessionVersion = 0;
export function getAuthSessionVersion(): string { return `${authSessionVersion}:${getRefreshToken() ?? ""}`; }

// Storage events also invalidate a session that changed away and back while
// this tab was waiting; comparing only the final token text misses that case.
if (typeof window !== 'undefined') {
  window.addEventListener?.('storage', (event: StorageEvent) => {
    if (event.storageArea === window.localStorage && (event.key === REFRESH_TOKEN_KEY || event.key === null)) {
      authSessionVersion++;
    }
  });
}

function assertAuthSession(version: string | null): void {
  if (version !== null && version !== getAuthSessionVersion()) {
    throw new ApiError('حساب کاربری تغییر کرده است؛ پاسخ درخواست قبلی کنار گذاشته شد.', 409, null);
  }
}

export function saveAuthTokens(tokens: AuthTokens): void {
  if (!storageAvailable()) return;
  if (getRefreshToken() !== tokens.refresh) authSessionVersion++;
  window.localStorage.setItem(ACCESS_TOKEN_KEY, tokens.access);
  window.localStorage.setItem(REFRESH_TOKEN_KEY, tokens.refresh);
}

export function clearAuthTokens(): void {
  authSessionVersion++;
  if (!storageAvailable()) return;
  window.localStorage.removeItem(ACCESS_TOKEN_KEY);
  window.localStorage.removeItem(REFRESH_TOKEN_KEY);
}

function firstErrorMessage(payload: unknown): string | null {
  if (typeof payload === "string" && payload.trim()) {
    return payload;
  }
  if (Array.isArray(payload)) {
    for (const item of payload) {
      const message = firstErrorMessage(item);
      if (message) return message;
    }
  }
  if (payload && typeof payload === "object") {
    const record = payload as Record<string, unknown>;
    for (const key of ["detail", "error", ...Object.keys(record)]) {
      const message = firstErrorMessage(record[key]);
      if (message) return message;
    }
  }
  return null;
}

async function readResponseBody(response: Response): Promise<unknown> {
  const text = await response.text();
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

let refreshPromise: Promise<string> | null = null;

class RejectedRefreshError extends ApiError {
  constructor(message: string, status: number, payload: unknown,
    readonly rejectedSession: string, readonly clearedSession: string) {
    super(message, status, payload);
  }
}

async function refreshAccessToken(session: string): Promise<string> {
  assertAuthSession(session);
  const refresh = getRefreshToken();
  if (!refresh) throw new Error("No refresh token is available.");

  const { response, payload } = await withRequestTimeout(async (signal) => {
    const response = await fetch(`${API_BASE_URL}/auth/token/refresh/`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ refresh }),
    signal,
    });
    return { response, payload: await readResponseBody(response) };
  }, 20_000).catch((error) => { assertAuthSession(session); throw error; });
  assertAuthSession(session);
  if (!response.ok) {
    if ([400, 401, 403].includes(response.status)) {
      clearAuthTokens();
      throw new RejectedRefreshError(
        firstErrorMessage(payload) || 'نشست شما منقضی شده است.', response.status, payload,
        session, getAuthSessionVersion(),
      );
    }
    throw new ApiError(
      firstErrorMessage(payload) || "نشست شما منقضی شده است.",
      response.status,
      payload,
    );
  }

  const access = (payload as { access: string }).access;
  saveAuthTokens({ access, refresh });
  return access;
}

let refreshPromiseSession: string | null = null;
async function getFreshAccessToken(session = getAuthSessionVersion()): Promise<string> {
  assertAuthSession(session);
  if (!refreshPromise || refreshPromiseSession !== session) {
    refreshPromiseSession = session;
    const pending = refreshAccessToken(session).finally(() => {
      if (refreshPromise === pending) refreshPromise = null;
    });
    refreshPromise = pending;
  }
  return refreshPromise;
}

export async function getRealtimeAccessToken(forceRefresh = false): Promise<string | null> {
  const access = getAccessToken();
  if (!getRefreshToken()) return null;
  if (!forceRefresh && access) {
    try {
      const encoded = access.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
      const payload = JSON.parse(atob(encoded)) as { exp?: number };
      if (typeof payload.exp === 'number' && payload.exp * 1000 > Date.now() + 30_000) return access;
    } catch { /* Refresh an invalid token. */ }
  }
  try {
    return await getFreshAccessToken();
  } catch {
    return null;
  }
}

export interface ApiRequestOptions extends RequestInit {
  authenticated?: boolean;
  timeoutMs?: number;
}

interface RequestSession {
  version: string;
  refresh: string | null;
  access: string | null;
}

export async function apiRequest<T>(
  path: string,
  options: ApiRequestOptions = {},
  retryAfterRefresh = true,
): Promise<T> {
  const session = options.authenticated ? {
    version: getAuthSessionVersion(), refresh: getRefreshToken(), access: getAccessToken(),
  } : null;
  return requestWithSession<T>(path, options, retryAfterRefresh, session);
}

async function requestWithSession<T>(
  path: string, options: ApiRequestOptions, retryAfterRefresh: boolean, session: RequestSession | null,
): Promise<T> {
  const { authenticated = false, headers, timeoutMs, ...requestOptions } = options;
  assertAuthSession(session?.version ?? null);
  const requestHeaders = new Headers(headers);
  if (
    requestOptions.body &&
    !(requestOptions.body instanceof FormData) &&
    !requestHeaders.has("Content-Type")
  ) {
    requestHeaders.set("Content-Type", "application/json");
  }

  const requestSession = session?.version ?? null;
  const access = session?.access;
  if (access) requestHeaders.set("Authorization", `Bearer ${access}`);

  const { response, payload } = await withRequestTimeout(async (signal) => {
    const response = await fetch(`${API_BASE_URL}${path}`, {
      ...requestOptions,
      headers: requestHeaders,
      signal,
    });
    return { response, payload: await readResponseBody(response) };
  }, timeoutMs ?? (requestOptions.method && requestOptions.method !== 'GET' ? 120_000 : 20_000), requestOptions.signal)
    .catch((error) => { assertAuthSession(requestSession); throw error; });

  assertAuthSession(requestSession);

  if (response.status === 401 && authenticated && retryAfterRefresh && session) {
    if (session.refresh) {
      try {
        const freshAccess = await getFreshAccessToken(session.version);
        assertAuthSession(session.version);
        return requestWithSession<T>(path,
          { ...requestOptions, headers: requestHeaders, authenticated: true, timeoutMs },
          false, { ...session, access: freshAccess });
      } catch (error) {
        // A rejected refresh has already cleared precisely this session. Keep
        // its normal 401 result so auth-store cleanup still works, including
        // callers sharing that refresh; never clear a subsequent login.
        const expiredHere = error instanceof RejectedRefreshError
          && error.rejectedSession === session.version && error.clearedSession === getAuthSessionVersion();
        if (!expiredHere) {
          assertAuthSession(session.version);
          throw error;
        }
      }
    } else {
      clearAuthTokens();
    }
  }

  if (!response.ok) {
    throw new ApiError(
      firstErrorMessage(payload) || "خطا در ارتباط با سرور.",
      response.status,
      payload,
    );
  }

  return payload as T;
}
