import { apiRequest, getAuthSessionVersion } from '@/lib/api';

export type ReviewStatus = 'pending' | 'approved' | 'rejected';
export const reviewStatusLabels: Record<ReviewStatus, string> = { pending: 'در انتظار بررسی', approved: 'منتشرشده', rejected: 'منتشرنشده' };
export interface BusinessReview {
  id: number; rating: number; text: string; author_name: string;
  created_at: string; updated_at: string; reply: string; replied_at: string | null;
  version?: number; status?: ReviewStatus; reply_status?: ReviewStatus;
  moderation_note?: string; reply_note?: string;
  business_name?: string; business_slug?: string; business_kind?: 'gallery' | 'agency';
}
export interface ReviewPage {
  count: number; next: string | null; previous: string | null; results: BusinessReview[];
  summary?: { count: number; average: number | null };
}
async function request<T>(path: string, options: Parameters<typeof apiRequest>[1] = {}, authenticated = true): Promise<T> {
  const session = getAuthSessionVersion();
  const result = await apiRequest<T>(`/businesses/${path}`, { ...options, authenticated, cache: 'no-store' });
  if (authenticated && session !== getAuthSessionVersion()) throw new Error('حساب کاربری تغییر کرده است؛ اطلاعات را به‌روز کنید.');
  return result;
}
const publicPath = (slug: string) => `${encodeURIComponent(slug)}/reviews/`;
export const businessReviewsApi = {
  list: (slug: string, page: number, signal: AbortSignal) => request<ReviewPage>(`${publicPath(slug)}?page=${page}`, { signal }, false),
  own: (slug: string, signal: AbortSignal) => request<BusinessReview | null>(`${publicPath(slug)}mine/`, { signal }),
  save: (slug: string, rating: number, text: string, version?: number) => request<BusinessReview>(`${publicPath(slug)}${version ? 'mine/' : ''}`, { method: version ? 'PUT' : 'POST', body: JSON.stringify({ rating, text, version }) }),
  remove: (slug: string, version: number) => request<void>(`${publicPath(slug)}mine/`, { method: 'DELETE', body: JSON.stringify({ version }) }),
  company: (page: number, signal: AbortSignal) => request<ReviewPage>(`me/reviews/?page=${page}`, { signal }),
  reply: (review: BusinessReview, text: string) => request<BusinessReview>(`me/reviews/${review.id}/reply/`, { method: 'POST', body: JSON.stringify({ text, version: review.version }) }),
  removeReply: (review: BusinessReview) => request<BusinessReview>(`me/reviews/${review.id}/reply/`, { method: 'DELETE', body: JSON.stringify({ version: review.version }) }),
  admin: (page: number, status: string, signal: AbortSignal) => request<ReviewPage>(`admin/reviews/?page=${page}&status=${encodeURIComponent(status)}`, { signal }),
  moderate: (review: BusinessReview, target: 'review' | 'reply', status: 'approved' | 'rejected', note: string) => request<BusinessReview>(`admin/reviews/${review.id}/`, { method: 'PATCH', body: JSON.stringify({ version: review.version, target, status, note }) }),
};
