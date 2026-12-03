import { apiRequest, getAuthSessionVersion } from './api';
import type { Page } from './operations-api';

export type CaseStatus = '' | 'new' | 'reviewing' | 'resolved';
export interface CaseRecord { id: number; subject: string; description: string; status: string; response: string; listing: number | null; created_at?: string; updated_at: string; requester_id?: number; requester_name?: string }
export type CaseQuery = { q: string; requester: string; status: CaseStatus; page: number };
export const emptyCaseQuery: CaseQuery = { q: '', requester: '', status: '', page: 1 };

export function caseListPath(reviewer: boolean, query: CaseQuery) {
  const params = new URLSearchParams({ page: String(query.page) });
  if (query.q.trim()) params.set('q', query.q.trim());
  if (query.status) params.set('status', query.status);
  if (reviewer && query.requester.trim()) params.set('requester', query.requester.trim());
  return `/operations/${reviewer ? 'organization' : 'cases'}/?${params}`;
}

export async function getCaseList(reviewer: boolean, query: CaseQuery, signal: AbortSignal) {
  const session = getAuthSessionVersion();
  const data = await apiRequest<Page<CaseRecord>>(caseListPath(reviewer, query), { signal, authenticated: true, cache: 'no-store' });
  if (session !== getAuthSessionVersion()) throw new Error('حساب کاربری تغییر کرده است؛ پرونده‌ها را دوباره دریافت کنید.');
  if (!data || !Array.isArray(data.results) || !Number.isSafeInteger(data.count) || data.count < 0
      || data.results.length > 20 || !data.results.every(item => item && Number.isSafeInteger(item.id) && typeof item.subject === 'string' && typeof item.description === 'string' && typeof item.response === 'string' && typeof item.updated_at === 'string')
      || !(data.next === null || typeof data.next === 'string')) throw new Error('پاسخ فهرست پرونده‌ها معتبر نیست. دوباره تلاش کنید.');
  return data;
}
