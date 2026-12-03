import { API_BASE_URL, apiRequest, getAuthSessionVersion, getRealtimeAccessToken } from '@/lib/api';
import { withRequestTimeout } from '@/lib/request-timeout';

export const organizationDatasets = { cases: 'پرونده‌ها', permits: 'دفتر بررسی مجوزها', listings: 'آگهی‌ها', businesses: 'مجموعه‌ها' };
export type OrganizationDataset = keyof typeof organizationDatasets;
export type OrgFilters = { days: number; dataset: OrganizationDataset; state: string };
export interface OrganizationReportRows {
  results: Record<string, string | number | null>[]; count: number; next: string | null; previous: string | null;
  title: string; columns: { key: string; label: string; type: string; choices?: Record<string, string> }[];
  states: Record<string, string>; since: string; generated_at: string; export_limit: number;
}
export interface OrganizationReportSummary { totals: Record<OrganizationDataset, number>; groups: Record<OrganizationDataset, Record<string, number>>; days: { date: string; cases: number }[]; generated_at: string }
const base = '/operations/reports/organization/';
function params(filters: OrgFilters) { return new URLSearchParams({ days: String(filters.days), dataset: filters.dataset, state: filters.state }); }
async function request<T>(path: string, signal: AbortSignal): Promise<T> {
  const session = getAuthSessionVersion();
  const result = await apiRequest<T>(base + path, { signal, authenticated: true, cache: 'no-store' });
  if (session !== getAuthSessionVersion()) throw new Error('حساب کاربری تغییر کرده است.');
  return result;
}
export function getOrganizationReport(days: number, signal: AbortSignal) { return request<OrganizationReportSummary>(`summary/?days=${days}`, signal); }
export function getOrganizationRows(filters: OrgFilters, page: number, signal: AbortSignal) { return request<OrganizationReportRows>(`rows/?${params(filters)}&page=${page}`, signal); }
export async function downloadOrganizationReport(filters: OrgFilters, signal: AbortSignal) {
  const session = getAuthSessionVersion();
  let token = await getRealtimeAccessToken();
  if (!token || session !== getAuthSessionVersion()) throw new Error('برای دریافت گزارش دوباره وارد حساب شوید.');
  async function send() {
    return withRequestTimeout(async bounded => {
      const response = await fetch(`${API_BASE_URL}${base}export/?${params(filters)}`, { signal: bounded, headers: { Authorization: `Bearer ${token}` }, cache: 'no-store' });
      if (!response.ok) return { response, blob: null, error: await response.json().catch(() => null) };
      return { response, blob: await response.blob(), error: null };
    }, 90_000, signal);
  }
  let result = await send();
  if (result.response.status === 401) {
    token = await getRealtimeAccessToken(true);
    if (!token || session !== getAuthSessionVersion()) throw new Error('نشست شما منقضی شده است.');
    result = await send();
  }
  if (session !== getAuthSessionVersion() || signal.aborted) throw new Error('دریافت گزارش لغو شد.');
  if (!result.response.ok || !result.blob) throw new Error(result.error?.detail || 'دریافت خروجی انجام نشد.');
  const url = URL.createObjectURL(result.blob), link = document.createElement('a');
  link.href = url; link.download = `azadgozar-org-${filters.dataset}-${filters.days}.csv`; link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
