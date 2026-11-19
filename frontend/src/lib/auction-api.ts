import { apiRequest } from '@/lib/api';

export type AuctionStatus = 'active' | 'upcoming' | 'ended' | 'unpublished';
export const auctionResultLabel = { no_bids: 'بدون پیشنهاد', pending: 'منتظر تأیید', completed: 'تکمیل شده', cancelled: 'لغو شده' } as const;
type ResultStatus = keyof typeof auctionResultLabel;

export type ManagedAuction = {
  id: number; title: string; published: boolean; starts_at: string; ends_at: string;
  deposit_amount: string; deposit_editable: boolean; status: ResultStatus | null;
  seller: string | null; winner: string | null; winning_amount: string | null;
  buyer_confirmed: boolean; seller_confirmed: boolean;
};

type AuctionParticipant = { id: number; name: string };
export type AuctionProfile = AuctionParticipant & { purchases: number; sales: number };

export function getAuctionProfile(id: string | number, signal: AbortSignal, authenticated = false) {
  return apiRequest<AuctionProfile>(`/catalog/auctions/profiles/${encodeURIComponent(id)}/`, { signal, authenticated, cache: 'no-store' });
}

export interface AuctionSummary {
  id: number;
  title: string;
  brand: string;
  model: string;
  year: number;
  city: string;
  status: AuctionStatus;
  start_price: string;
  min_increment: string;
  deposit_amount: string;
  highest_bid: string | null;
  minimum_bid: string;
  bid_count: number;
  starts_at: string;
  ends_at: string;
  cover: string | null;
}

export interface AuctionDetail extends Omit<AuctionSummary, 'cover'> {
  result_status: ResultStatus | null;
  winner: AuctionParticipant | null;
  seller: AuctionParticipant | null;
  winning_amount: string | null;
  images: string[];
  trim: string;
  mileage: number;
  engine: string;
  transmission: string;
  fuel: string;
  drivetrain: string;
  color: string;
  body: string;
  condition: string;
  description: string;
  bids: { id: number; amount: string; created_at: string }[];
}

export function getManagedAuctions(page: number, signal: AbortSignal) {
  return apiRequest<{ results: ManagedAuction[]; next: string | null; previous: string | null }>(`/catalog/auctions/admin/?page=${page}`, {
    authenticated: true, signal, cache: 'no-store',
  });
}

export function updateManagedAuction(id: number, change: { deposit_amount: string } | { status: 'cancelled' } | { confirm_party: 'buyer' | 'seller' }) {
  return apiRequest<void>(`/catalog/auctions/admin/${id}/`, { authenticated: true, method: 'PATCH', body: JSON.stringify(change) });
}

interface AuctionList {
  results: AuctionSummary[];
  count: number;
  next: string | null;
  previous: string | null;
  brands: string[];
  models: string[];
}

export const auctionStatusLabel: Record<AuctionStatus, string> = {
  active: 'فعال',
  upcoming: 'به‌زودی',
  ended: 'پایان‌یافته',
  unpublished: 'خارج از فهرست عمومی',
};

export type MyAuctionSide = 'buying' | 'selling';
type MyAuction = {
  id: number;
  title: string;
  ends_at: string;
  status: AuctionStatus;
  my_bid: string | null;
  outcome: 'won' | 'lost' | null;
  result_status: ResultStatus | null;
  buyer_confirmed: boolean;
  seller_confirmed: boolean;
};

export function getMyAuctions(side: MyAuctionSide, page: number, signal: AbortSignal) {
  return apiRequest<{ results: MyAuction[]; previous: string | null; next: string | null }>(
    `/catalog/auctions/mine/?side=${side}&page=${page}`,
    { authenticated: true, signal, cache: 'no-store' },
  );
}

export function auctionMoney(amount: string) {
  return BigInt(amount).toLocaleString('fa-IR') + ' تومان';
}

export function listAuctions(query: URLSearchParams, signal: AbortSignal) {
  return apiRequest<AuctionList>('/catalog/auctions/?' + query.toString(), { signal, cache: 'no-store' });
}

export function getAuction(id: string, signal?: AbortSignal, authenticated = false) {
  return apiRequest<AuctionDetail>('/catalog/auctions/' + encodeURIComponent(id) + '/', { signal, authenticated, cache: 'no-store' });
}

export function submitAuctionBid(id: number, amount: string, requestId: string) {
  return apiRequest<{ id: number; amount: string }>('/catalog/auctions/' + id + '/bids/', {
    authenticated: true,
    method: 'POST',
    headers: { 'Idempotency-Key': requestId },
    body: JSON.stringify({ amount, accepted_rules: true }),
    timeoutMs: 15_000,
  });
}
