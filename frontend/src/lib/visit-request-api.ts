import { API_BASE_URL, apiRequest, getAccessToken } from '@/lib/api';
import type { CursorPage } from '@/lib/business-api';

export type VisitRequestStatus =
  | 'pending'
  | 'confirmed'
  | 'rejected'
  | 'cancelled'
  | 'completed';

export interface ListingVisitRequest {
  id: string;
  listing_id: number;
  listing_title: string;
  listing_city: string;
  contact_name: string;
  contact_phone: string;
  scheduled_for: string;
  requester_note: string;
  owner_note: string;
  status: VisitRequestStatus;
  status_label: string;
  responded_at: string | null;
  created_at: string;
  updated_at: string;
}

function visitPagePath(url: string | null | undefined, mode: 'mine' | 'managed'): string {
  const path = `/service-requests/visits/${mode}/`;
  if (!url) return `${path}?page_size=20`;
  const base = new URL(API_BASE_URL);
  const parsed = new URL(url, base);
  if (parsed.origin !== base.origin || parsed.pathname !== `${base.pathname.replace(/\/$/, '')}${path}`) {
    throw new Error('نشانی صفحه درخواست‌های بازدید نامعتبر است.');
  }
  parsed.searchParams.set('page_size', '20');
  return `${path}${parsed.search}`;
}

export function fetchVisitAvailability(listingId: number, date: string) {
  const params = new URLSearchParams({ listing: String(listingId), date });
  return apiRequest<{ date: string; unavailable_hours: number[] }>(
    `/service-requests/visits/availability/?${params.toString()}`,
  );
}

export function createListingVisitRequest(input: {
  listingId: number;
  contactName: string;
  contactPhone: string;
  scheduledFor: string;
  note?: string;
}) {
  return apiRequest<ListingVisitRequest>('/service-requests/visits/', {
    method: 'POST',
    authenticated: Boolean(getAccessToken()),
    body: JSON.stringify({
      listing: input.listingId,
      contact_name: input.contactName,
      contact_phone: input.contactPhone,
      scheduled_for: input.scheduledFor,
      requester_note: input.note || '',
    }),
  });
}

export function fetchMyListingVisitRequests(nextUrl?: string | null, signal?: AbortSignal) {
  return apiRequest<CursorPage<ListingVisitRequest>>(
    visitPagePath(nextUrl, 'mine'),
    { authenticated: true, signal },
  );
}

export function cancelMyListingVisitRequest(id: string) {
  return apiRequest<ListingVisitRequest>(
    `/service-requests/visits/mine/${encodeURIComponent(id)}/cancel/`,
    { method: 'POST', authenticated: true },
  );
}

export function fetchManagedListingVisitRequests(nextUrl?: string | null, signal?: AbortSignal) {
  return apiRequest<CursorPage<ListingVisitRequest>>(
    visitPagePath(nextUrl, 'managed'),
    { authenticated: true, signal },
  );
}

export function updateManagedListingVisitRequest(
  id: string,
  status: Exclude<VisitRequestStatus, 'pending'>,
  ownerNote?: string,
) {
  return apiRequest<ListingVisitRequest>(
    `/service-requests/visits/managed/${encodeURIComponent(id)}/`,
    {
      method: 'PATCH',
      authenticated: true,
      body: JSON.stringify({ status, ...(ownerNote !== undefined ? { owner_note: ownerNote } : {}) }),
    },
  );
}
