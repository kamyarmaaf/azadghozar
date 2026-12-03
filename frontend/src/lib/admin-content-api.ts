import { apiRequest, getAuthSessionVersion } from './api';
import type { ContentField } from './content-editor-form';

export type ContentRow = Record<string, string | number | boolean | null>;
export type ContentQuery = { q: string; publication: '' | 'published' | 'draft' | 'scheduled' | 'archived'; category: string; indexing: '' | 'index' | 'noindex'; media: '' | 'image' | 'video' | 'empty'; ordering: '' | 'newest' | 'oldest' | 'display'; page: number };
export const emptyContentQuery: ContentQuery = { q: '', publication: '', category: '', indexing: '', media: '', ordering: '', page: 1 };
export type ContentPage = { results: ContentRow[]; count: number; next: string | null; previous: string | null };
const kinds = ['articles', 'videos', 'faqs', 'banners', 'permits'];
function root(kind: string) { if (!kinds.includes(kind)) throw new Error('بخش محتوا معتبر نیست.'); return `/operations/${kind}/`; }
export function contentListPath(kind: string, query: ContentQuery) {
  const params = new URLSearchParams({ page: String(query.page) });
  if (kind !== 'permits') {
    for (const name of ['q', 'publication', 'ordering'] as const) if (query[name].trim()) params.set(name, query[name].trim());
    if (kind !== 'banners' && query.category) params.set('category', query.category);
    if (['articles', 'videos'].includes(kind) && query.indexing) params.set('indexing', query.indexing);
    if (kind === 'banners' && query.media) params.set('media', query.media);
  }
  return root(kind) + '?' + params;
}
async function read<T>(path: string, signal: AbortSignal, method = 'GET') {
  const session = getAuthSessionVersion();
  const result = await apiRequest<T>(path, { method, signal, authenticated: true, cache: 'no-store' });
  if (session !== getAuthSessionVersion()) throw new Error('حساب کاربری تغییر کرده است؛ محتوا را دوباره دریافت کنید.');
  return result;
}
function validRow(item: ContentRow) { return item && typeof item.id === 'number' && Number.isSafeInteger(item.id) && item.id > 0; }
export async function getAdminContentPage(kind: string, query: ContentQuery, signal: AbortSignal) {
  const data = await read<ContentPage>(contentListPath(kind, query), signal);
  if (!data || !Array.isArray(data.results) || data.results.length > 20 || !data.results.every(validRow)
      || !Number.isSafeInteger(data.count) || data.count < 0 || !(data.next === null || typeof data.next === 'string')) throw new Error('پاسخ فهرست محتوا معتبر نیست. دوباره تلاش کنید.');
  return data;
}
export async function getAdminContentSchema(kind: string, signal: AbortSignal) {
  const schema = await read<{ actions?: { POST?: Record<string, ContentField> } }>(root(kind), signal, 'OPTIONS');
  const fields = schema?.actions?.POST;
  if (!fields || typeof fields !== 'object' || Array.isArray(fields) || !Object.keys(fields).length) throw new Error('فرم ثبت این بخش در دسترس نیست.');
  return fields;
}
export async function getAdminContentDetail(kind: string, id: number, signal: AbortSignal) {
  const data = await read<ContentRow>(root(kind) + id + '/', signal);
  if (!validRow(data) || data.id !== id) throw new Error('اطلاعات کامل محتوای انتخاب‌شده معتبر نیست. دوباره تلاش کنید.');
  return data;
}
