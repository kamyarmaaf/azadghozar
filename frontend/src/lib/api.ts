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

async function refreshAccessToken(): Promise<string> {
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
  }, 20_000);
  if (getRefreshToken() !== refresh) {
    throw new ApiError("حساب کاربری تغییر کرده است؛ درخواست قبلی تکرار نشد.", 409, null);
  }
  if (!response.ok) {
    if ([400, 401, 403].includes(response.status)) clearAuthTokens();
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

let refreshPromiseToken: string | null = null;
async function getFreshAccessToken(): Promise<string> {
  const token = getRefreshToken();
  if (!refreshPromise || refreshPromiseToken !== token) {
    refreshPromiseToken = token;
    const pending = refreshAccessToken().finally(() => {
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

export async function apiRequest<T>(
  path: string,
  options: ApiRequestOptions = {},
  retryAfterRefresh = true,
): Promise<T> {
  const { authenticated = false, headers, timeoutMs, ...requestOptions } = options;
  const requestHeaders = new Headers(headers);
  if (
    requestOptions.body &&
    !(requestOptions.body instanceof FormData) &&
    !requestHeaders.has("Content-Type")
  ) {
    requestHeaders.set("Content-Type", "application/json");
  }

  const sessionRefresh = authenticated ? getRefreshToken() : null;
  const requestSession = authenticated ? getAuthSessionVersion() : null;
  const access = authenticated ? getAccessToken() : null;
  if (access) requestHeaders.set("Authorization", `Bearer ${access}`);

  const { response, payload } = await withRequestTimeout(async (signal) => {
    const response = await fetch(`${API_BASE_URL}${path}`, {
      ...requestOptions,
      headers: requestHeaders,
      signal,
    });
    return { response, payload: await readResponseBody(response) };
  }, timeoutMs ?? (requestOptions.method && requestOptions.method !== 'GET' ? 120_000 : 20_000), requestOptions.signal);

  if (authenticated && requestSession !== getAuthSessionVersion()) {
    throw new ApiError("حساب کاربری تغییر کرده است؛ پاسخ درخواست قبلی کنار گذاشته شد.", 409, null);
  }

  if (response.status === 401 && authenticated && retryAfterRefresh) {
    if (getRefreshToken() !== sessionRefresh) {
      throw new ApiError("حساب کاربری تغییر کرده است؛ درخواست قبلی تکرار نشد.", 409, null);
    }
    try {
      const freshAccess = await getFreshAccessToken();
      if (getRefreshToken() !== sessionRefresh) {
        throw new ApiError("حساب کاربری تغییر کرده است.", 409, null);
      }
      requestHeaders.set("Authorization", `Bearer ${freshAccess}`);
      return apiRequest<T>(
        path,
        { ...requestOptions, headers: requestHeaders, authenticated: false, timeoutMs },
        false,
      );
    } catch (error) {
      if (error instanceof ApiError && error.status === 409) throw error;
      if (!(error instanceof ApiError) || ![400, 401, 403].includes(error.status)) {
        if (sessionRefresh) throw error;
      }
      if (getRefreshToken() === sessionRefresh) clearAuthTokens();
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
