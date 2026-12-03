import { apiRequest, API_BASE_URL, getAuthSessionVersion } from '@/lib/api';
import type { AdminUser } from '@/lib/admin-users-api';

export type PlanKind = 'paid' | 'free' | 'purchases';
export type PlanStatus = 'active' | 'expired' | 'replaced' | 'scheduled';
export interface PlanPerson { id: number; name: string; phone: string; username: string }
export interface AdminPlan {
  id: number; kind: 'paid' | 'free'; status: PlanStatus; tier: string; term_months: number;
  starts_at: string; ends_at: string; user: PlanPerson;
  business: { id: number; name: string; kind: string; verification_status: string } | null;
  paid_amount: number | null; replaced_by_id: number | null; replaces_id: number | null;
  quota: { limit: number; used: number; remaining: number; boosts_remaining: number; pins_remaining: number; cycle_ends_at: string } | null;
}
export interface AdminPurchase {
  id: number; kind: 'plan' | 'bundle'; user: PlanPerson; business: { id: number; name: string };
  plan_id: number; tier: string; term_months: number; status: PlanStatus;
  amount: number; initial_debit: number; sandbox_debit: number; created_at: string;
}
export type PlanRow = AdminPlan | AdminPurchase;
export interface PlanFilters { kind: PlanKind; q?: string; status?: string; tier?: string; term?: string; user?: number; business?: number; plan?: number }
export interface PlanPage { results: PlanRow[]; next: string | null; previous: string | null }
async function request<T>(path: string, signal: AbortSignal) {
  const session = getAuthSessionVersion();
  const data = await apiRequest<T>(path, { authenticated: true, signal, cache: 'no-store' });
  if (session !== getAuthSessionVersion()) throw new Error('حساب کاربری تغییر کرده است.');
  return data;
}
export function planCursor(link: string | null) {
  if (!link) return null;
  const url = new URL(link, API_BASE_URL);
  const cursor = url.searchParams.get('cursor');
  if (url.pathname !== new URL(API_BASE_URL+'/businesses/admin/plans/').pathname || !cursor || cursor.length > 2048) throw new Error('نشانی صفحه‌بندی معتبر نیست.');
  return cursor;
}
export async function getAdminPlans(filters: PlanFilters, cursor: string | null, signal: AbortSignal): Promise<PlanPage> {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(filters)) if (value !== '' && value !== undefined) params.set(key, String(value));
  if (cursor) params.set('cursor', cursor);
  const data = await request<PlanPage>('/businesses/admin/plans/?'+params, signal);
  return { ...data, next: planCursor(data.next), previous: planCursor(data.previous) };
}
export const getAdminPlan = (id: number, kind: 'paid' | 'free', signal: AbortSignal) => request<AdminPlan>(`/businesses/admin/plans/${id}/?kind=${kind}`, signal);
export const searchAdmin = (query: string, signal: AbortSignal) => request<{ users: AdminUser[]; listings: { id: number; brand_name: string; model_name: string; production_year: number; status: string }[]; more_users: boolean; more_listings: boolean }>('/auth/admin/search/?'+new URLSearchParams({ q: query }), signal);
