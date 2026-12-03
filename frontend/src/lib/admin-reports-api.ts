import { API_BASE_URL, apiRequest, getAuthSessionVersion } from '@/lib/api';

export const auditAreas = { users: 'کاربران و نقش‌ها', listings: 'آگهی‌ها', businesses: 'مجموعه‌ها', reviews: 'نظرات مجموعه‌ها', services: 'خدمات و بازدیدها', content: 'مدیریت محتوا', support: 'پشتیبانی', settings: 'تنظیمات و درگاه‌ها', auctions: 'مزایده‌ها', newsletter: 'خبرنامه', broadcasts: 'اعلان همگانی', organization: 'پرونده‌ها و مجوزها', other: 'سایر موارد' };
export interface AdminAuditEvent {
  id: number; actor_id: number | null; actor_label: string; area: string; area_label: string;
  action: string; action_label: string; target_type: string; target_id: string; source: 'api' | 'django_admin';
  method: string; http_status: number | null; created_at: string;
}
export type DailyMetric = { date: string; views: number; contacts: number; users: number; listings: number; services: number };
export interface AdminReport {
  since: string; generated_at: string; time_zone: string; days: DailyMetric[];
  totals: Omit<DailyMetric, 'date'>;
  listing_statuses: Record<string, number>;
  top_listings: { id: number; title: string; views: number }[];
}
export interface AdminAuditPage { results: AdminAuditEvent[]; next: string | null; previous: string | null }
async function request<T>(path: string, signal: AbortSignal): Promise<T> {
  const session = getAuthSessionVersion();
  const data = await apiRequest<T>(`/operations/reports/${path}`, { signal, authenticated: true, cache: 'no-store' });
  if (session !== getAuthSessionVersion()) throw new Error('حساب کاربری تغییر کرده است؛ گزارش را دوباره دریافت کنید.');
  return data;
}
export function getAdminReport(days: number, signal: AbortSignal) { return request<AdminReport>(`summary/?days=${days}`, signal); }
function cursorFromLink(value: string | null): string | null {
  if (!value) return null;
  const url = new URL(value, API_BASE_URL);
  const expected = new URL(`${API_BASE_URL}/operations/reports/audit/`).pathname;
  const cursor = url.searchParams.get('cursor');
  if (url.pathname !== expected || !cursor || cursor.length > 2048) throw new Error('نشانی صفحهٔ تاریخچه معتبر نیست.');
  // Only an opaque cursor is copied; credentials never follow a server URL.
  return cursor;
}
export async function getAdminAudit(input: { days: number; area: string; actor: string; cursor: string | null }, signal: AbortSignal): Promise<AdminAuditPage> {
  const params = new URLSearchParams({ days: String(input.days) });
  if (input.area) params.set('area', input.area);
  if (input.actor) params.set('actor', input.actor);
  if (input.cursor) params.set('cursor', input.cursor);
  const data = await request<AdminAuditPage>(`audit/?${params}`, signal);
  return { ...data, next: cursorFromLink(data.next), previous: cursorFromLink(data.previous) };
}
