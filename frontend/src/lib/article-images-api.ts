import { apiRequest, getAuthSessionVersion } from './api';
export type ArticleImageAsset = { id: number; url: string; original_name: string; alt_text: string; width: number; height: number; size: number };
export type ArticleImagePage = { results: ArticleImageAsset[]; count: number; next: string | null; previous: string | null };
function validAsset(value: ArticleImageAsset) { return value && Number.isSafeInteger(value.id) && value.id > 0 && typeof value.url === 'string' && typeof value.original_name === 'string' && typeof value.alt_text === 'string' && [value.width, value.height, value.size].every(number => Number.isSafeInteger(number) && number > 0); }
async function request<T>(path: string, signal: AbortSignal, body?: FormData) {
  const session = getAuthSessionVersion();
  const result = await apiRequest<T>('/operations/article-images/' + path, { authenticated: true, cache: 'no-store', signal, ...(body ? { method: 'POST', body } : {}) });
  if (session !== getAuthSessionVersion()) throw new Error('حساب کاربری تغییر کرده است.');
  return result;
}
export async function listArticleImages(page: number, query: string, signal: AbortSignal) {
  const result = await request<ArticleImagePage>('?' + new URLSearchParams({ page: String(page), q: query.trim() }), signal);
  if (!result || !Array.isArray(result.results) || result.results.length > 20 || !result.results.every(validAsset) || !Number.isSafeInteger(result.count) || result.count < 0) throw new Error('کتابخانهٔ تصاویر دریافت نشد.');
  return result;
}
export async function uploadArticleImage(file: File, alt: string, signal: AbortSignal) {
  if (!/\.(jpe?g|png|webp)$/i.test(file.name) || !file.size || file.size > 5 * 1024 * 1024) throw new Error('تصویر JPEG، PNG یا WebP با حداکثر حجم ۵ مگابایت انتخاب کنید.');
  const body = new FormData(); body.set('image', file); body.set('alt_text', alt.slice(0, 300));
  const asset = await request<ArticleImageAsset>('', signal, body);
  if (!validAsset(asset)) throw new Error('پاسخ بارگذاری تصویر معتبر نیست.');
  return asset;
}
