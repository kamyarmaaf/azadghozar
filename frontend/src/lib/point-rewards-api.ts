import { apiRequest, API_BASE_URL, getAuthSessionVersion } from '@/lib/api';
export type RewardKind = 'boost' | 'listing_credit';
export interface PointReward { kind: RewardKind; label: string; cost: number; enabled: boolean }
export interface RewardCatalog { balance: number; earned: number; spent: number; listing_credits: number; rewards: PointReward[] }
export interface RewardReceipt { id: number; kind: RewardKind; label: string; cost: number; listing_id: number | null; listing_label: string; created_at: string }
export interface RewardPage<T> { results: T[]; next: string | null; previous: string | null }
export interface BoostTarget { id: number; label: string }
const root = '/auth/referrals/rewards/';
async function request<T>(path: string, options: Parameters<typeof apiRequest>[1] = {}): Promise<T> {
  const session = getAuthSessionVersion();
  const result = await apiRequest<T>(path, { ...options, authenticated: true, cache: 'no-store' });
  if (session !== getAuthSessionVersion()) throw new Error('حساب کاربری تغییر کرده است؛ صفحه را دوباره باز کنید.');
  return result;
}
export function rewardCursor(link: string | null, section: 'history' | 'targets'): string | null {
  if (!link) return null;
  const base = new URL(API_BASE_URL), url = new URL(link, base);
  if (url.pathname !== base.pathname.replace(/\/$/, '') + root + section + '/') throw new Error('نشانی صفحه‌بندی نامعتبر است.');
  const cursor = url.searchParams.get('cursor');
  if (!cursor || cursor.length > 2048) throw new Error('شناسه صفحه‌بندی نامعتبر است.');
  return cursor;
}
export const pointRewardsApi = {
  catalog: (signal: AbortSignal) => request<RewardCatalog>(root, { signal }),
  history: (cursor: string | null, signal: AbortSignal) => request<RewardPage<RewardReceipt>>(`${root}history/?${new URLSearchParams(cursor ? { cursor } : {})}`, { signal }),
  targets: (cursor: string | null, q: string, signal: AbortSignal) => request<RewardPage<BoostTarget>>(`${root}targets/?${new URLSearchParams({ ...(cursor ? { cursor } : {}), q })}`, { signal }),
  redeem: (kind: RewardKind, expected_cost: number, key: string, listing_id?: number) => request<{ receipt: RewardReceipt; balance: number; replayed: boolean }>(`${root}redeem/`, { method: 'POST', headers: { 'Idempotency-Key': key }, body: JSON.stringify({ kind, expected_cost, ...(listing_id ? { listing_id } : {}), confirmed: true }) }),
};
