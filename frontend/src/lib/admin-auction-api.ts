import { managedAuctionRequest, type ManagedAuction } from '@/lib/auction-api';
import type { CursorPage } from '@/lib/listing-api';

export type AuctionCandidate = { id: number; title: string; city: string; owner_name: string; cover: string | null; expires_at: string | null; updated_at: string; eligible: boolean };
export type AuctionConfiguration = ManagedAuction & { listing: AuctionCandidate };
export type AuctionDraft = { listing_id: number; start_price: string; min_increment: string; deposit_amount: string; starts_at: string; ends_at: string; expected_listing_updated_at: string; expected_updated_at?: string };

export async function getAuctionCandidates(input: { q: string; cursor: string | null; auctionId?: number }, signal: AbortSignal) {
  const params = new URLSearchParams({ page_size: '12' });
  if (input.q.trim()) params.set('q', input.q.trim());
  if (input.cursor) params.set('cursor', input.cursor);
  if (input.auctionId) params.set('auction_id', String(input.auctionId));
  const result = await managedAuctionRequest<CursorPage<AuctionCandidate>>(`/catalog/auctions/admin/candidates/?${params}`, { signal });
  if (!result || !Array.isArray(result.results) || !result.results.every(item => item && Number.isSafeInteger(item.id) && typeof item.updated_at === 'string')
    || !(result.next === null || typeof result.next === 'string') || !(result.previous === null || typeof result.previous === 'string')) throw new Error('پاسخ جست‌وجوی خودرو معتبر نیست. دوباره تلاش کنید.');
  return result;
}
function requireConfiguration(item: AuctionConfiguration, expectedId?: number) {
  if (!item || !Number.isSafeInteger(item.id) || (expectedId !== undefined && item.id !== expectedId)
    || !item.listing || item.listing.id !== item.listing_id || typeof item.updated_at !== 'string') throw new Error('پاسخ تنظیمات مزایده معتبر نیست. دوباره تلاش کنید.');
  return item;
}
export async function getAuctionConfiguration(id: number, signal: AbortSignal) {
  return requireConfiguration(await managedAuctionRequest<AuctionConfiguration>(`/catalog/auctions/admin/${id}/configuration/`, { signal }), id);
}
export async function saveAuctionDraft(body: AuctionDraft, requestId: string, auctionId?: number) {
  const item = await managedAuctionRequest<AuctionConfiguration>(auctionId ? `/catalog/auctions/admin/${auctionId}/configuration/` : '/catalog/auctions/admin/', {
    method: auctionId ? 'PATCH' : 'POST', headers: { 'Idempotency-Key': requestId }, body: JSON.stringify(body),
  });
  return requireConfiguration(item, auctionId);
}
export async function changeAuctionPublication(item: AuctionConfiguration, action: 'publish' | 'withdraw' | 'archive') {
  const result = await managedAuctionRequest<AuctionConfiguration>(`/catalog/auctions/admin/${item.id}/${action}/`, {
    method: 'POST', body: JSON.stringify({ expected_updated_at: item.updated_at, expected_listing_updated_at: item.listing.updated_at }),
  });
  return requireConfiguration(result, item.id);
}

/** Keep uncertain attempts bounded; retrying a form (including A -> B -> A) reuses its original key. */
export class AuctionCreationAttempts {
  private keys = new Map<string, string>();
  keyFor(body: AuctionDraft) {
    const key = JSON.stringify([body.listing_id, BigInt(body.start_price).toString(), BigInt(body.min_increment).toString(), BigInt(body.deposit_amount).toString(), new Date(body.starts_at).toISOString(), new Date(body.ends_at).toISOString()]);
    let value = this.keys.get(key);
    if (!value) {
      if (this.keys.size >= 32) throw new Error('تعداد تلاش‌های نامشخص زیاد شده است؛ پیش از ثبت تازه، فهرست مزایده‌ها را بررسی کنید.');
      value = crypto.randomUUID(); this.keys.set(key, value);
    }
    return value;
  }
  clear() { this.keys.clear(); }
}
