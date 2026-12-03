import { API_BASE_URL, apiRequest, getAuthSessionVersion, getRealtimeAccessToken } from '@/lib/api';
import { withRequestTimeout } from '@/lib/request-timeout';

export type PrivacyKind = 'export' | 'deletion';
export const privacyStatuses: Record<string, string> = { verifying: 'منتظر تأیید شماره', pending: 'ثبت‌شده', reviewing: 'در حال بررسی', approved: 'تأیید درخواست؛ منتظر اجرای حذف', rejected: 'ردشده', cancelled: 'لغوشده', ready: 'آماده دریافت', expired: 'منقضی‌شده' };
export interface PrivacyRequest {
  id: string; tracking_code: string; kind: PrivacyKind; status: string; status_label: string; reason: string; reply: string;
  created_at: string; updated_at: string; verified_at: string | null; downloaded_at: string | null; expires_at: string | null; resend_at: string | null; otp_expires_at: string | null;
  events?: { status: string; message: string; created_at: string }[];
  user?: { id: number | null; name: string; phone: string; active: boolean };
  review_checks?: { wallet: { initial_credit: number; sandbox_credit: number }[]; held_deposits: number; pending_topups: number; open_services: number; business_owner: boolean } | null;
}
export interface PrivacyPage { results: PrivacyRequest[]; count: number; next: string | null; previous: string | null }
const root = '/auth/privacy/requests/';
const adminRoot = '/auth/admin/privacy/requests/';
const path = (id: string, admin = false) => `${admin ? adminRoot : root}${encodeURIComponent(id)}/`;
const options = (signal: AbortSignal, method = 'GET', data?: unknown) => ({ authenticated: true, cache: 'no-store' as const, signal, method, timeoutMs: 30000, ...(data === undefined ? {} : { body: JSON.stringify(data) }) });
export const privacyApi = {
  list: (page: number, signal: AbortSignal) => apiRequest<PrivacyPage>(`${root}?page=${page}`, options(signal)),
  start: (kind: PrivacyKind, reason: string, key: string, signal: AbortSignal) => apiRequest<PrivacyRequest>(root, options(signal, 'POST', { kind, reason, client_request_id: key, confirmed: true })),
  read: (id: string, signal: AbortSignal, admin = false) => apiRequest<PrivacyRequest>(path(id, admin), options(signal)),
  send: (id: string, signal: AbortSignal) => apiRequest<PrivacyRequest>(path(id) + 'send-otp/', options(signal, 'POST', {})),
  verify: (id: string, otp: string, signal: AbortSignal) => apiRequest<PrivacyRequest>(path(id) + 'verify-otp/', options(signal, 'POST', { otp })),
  cancel: (id: string, signal: AbortSignal) => apiRequest<PrivacyRequest>(path(id), options(signal, 'DELETE')),
  adminList: (page: number, q: string, status: string, signal: AbortSignal) => apiRequest<PrivacyPage>(`${adminRoot}?${new URLSearchParams({ page: String(page), q, status })}`, options(signal)),
  review: (item: PrivacyRequest, status: string, reply: string, signal: AbortSignal) => apiRequest<PrivacyRequest>(path(item.id, true), options(signal, 'PATCH', { status, reply, expected_updated_at: item.updated_at })),
};

export async function downloadPersonalData(id: string, signal: AbortSignal) {
  const session = getAuthSessionVersion();
  let token = await getRealtimeAccessToken();
  const valid = () => { if (signal.aborted || session !== getAuthSessionVersion()) throw new Error('دریافت اطلاعات لغو شد یا حساب تغییر کرد.'); };
  valid();
  if (!token) throw new Error('برای دریافت اطلاعات دوباره وارد حساب شوید.');
  const send = () => withRequestTimeout(async bounded => {
    const response = await fetch(`${API_BASE_URL}${path(id)}download/`, { signal: bounded, headers: { Authorization: `Bearer ${token}` }, cache: 'no-store' });
    if (!response.ok) { const error = await response.json().catch(() => null); return { status: response.status, error: error?.detail, blob: null }; }
    if (!response.headers.get('content-type')?.includes('application/json')) throw new Error('فایل دریافتی معتبر نیست.');
    return { status: response.status, error: null, blob: await response.blob() };
  }, 90000, signal);
  let result = await send(); valid();
  if (result.status === 401) { token = await getRealtimeAccessToken(true); valid(); if (!token) throw new Error('نشست شما منقضی شده است.'); result = await send(); valid(); }
  if (!result.blob) throw new Error(result.error || 'خروجی آماده نیست یا منقضی شده است؛ درخواست تازه ثبت کنید.');
  const url = URL.createObjectURL(result.blob), link = document.createElement('a');
  link.href = url; link.download = `azadgozar-personal-${id}.json`; link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
