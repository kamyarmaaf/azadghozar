import { apiRequest, getAuthSessionVersion } from '@/lib/api';
import type { AdminPendingListing, CursorPage, ListingCampaign, ListingStatus, VehicleListing } from '@/lib/listing-api';

export interface AdminManagedListing extends AdminPendingListing {
  status: ListingStatus; status_label: string; owner_id: number; owner_phone: string;
  business_name: string; city: string; updated_at: string; published_at: string | null;
  expires_at: string | null; view_count: number; rejection_reason: string;
  is_instant_sale: boolean; is_special_sale: boolean; has_unsettled_auction: boolean; publication_expired: boolean;
}
export type ListingReviewAction = 'approve' | 'reject' | 'stop' | 'requeue';
async function request<T>(path: string, options: Parameters<typeof apiRequest>[1] = {}) {
  const session = getAuthSessionVersion();
  const result = await apiRequest<T>(path, { ...options, authenticated: true, cache: 'no-store' });
  if (session !== getAuthSessionVersion()) throw new Error('حساب مدیر تغییر کرده است؛ اطلاعات را دوباره دریافت کنید.');
  return result;
}
export async function fetchAdminManagedListings(query: { q: string; status: string; ordering: string; cursor: string | null }, signal: AbortSignal) {
  const params = new URLSearchParams({ ordering: query.ordering });
  if (query.q.trim()) params.set('q', query.q.trim());
  if (query.status) params.set('status', query.status);
  if (query.cursor) params.set('cursor', query.cursor);
  const result = await request<CursorPage<AdminManagedListing>>(`/catalog/listings/admin-list/?${params}`, { signal });
  if (!result || !Array.isArray(result.results)
    || !(result.next === null || typeof result.next === 'string') || !(result.previous === null || typeof result.previous === 'string')
    || !result.results.every(item => item && Number.isSafeInteger(item.id) && typeof item.updated_at === 'string')) {
    throw new Error('پاسخ فهرست مدیریت آگهی‌ها معتبر نیست. دوباره تلاش کنید.');
  }
  return result;
}
export async function fetchAdminListingDetail(id: number, signal: AbortSignal) {
  const result = await request<VehicleListing>(`/catalog/listings/${id}/`, { signal });
  if (!result || result.id !== id || !Array.isArray(result.image_files)) throw new Error('پاسخ جزئیات آگهی معتبر نیست. دوباره تلاش کنید.');
  return result;
}
export function reviewAdminListing(id: number, action: ListingReviewAction, body: {
  expected_updated_at: string; reason?: string; campaign?: ListingCampaign;
}) {
  return request<VehicleListing>(`/catalog/listings/${id}/${action}/`, { method: 'POST', body: JSON.stringify(body) });
}
