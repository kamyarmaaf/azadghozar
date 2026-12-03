import { apiRequest, getAuthSessionVersion } from './api';
import type { ContentField } from './content-editor-form';

export const catalogKinds = { brands: 'برندها', models: 'مدل‌ها', trims: 'تیپ‌ها', 'body-types': 'نوع بدنه' };
export type CatalogKind = keyof typeof catalogKinds;
export type CatalogRow = Record<string, string | number | boolean | null> & { id: number; name: string; updated_at: string; is_active: boolean };
export type CatalogPage = { count: number; next: string | null; previous: string | null; results: CatalogRow[] };
export type CatalogQuery = { page: number; q: string; active: '' | 'true' | 'false'; ordering: '' | 'newest' | 'oldest' | 'display'; parent?: number };
export type CatalogParent = { id: number; label: string };
export function catalogTitle(row: CatalogRow) { return String(row.name_fa || row.name); }
function root(kind: CatalogKind) {
  if (!Object.hasOwn(catalogKinds, kind)) throw new Error('بخش کاتالوگ معتبر نیست.');
  return `/catalog/${kind}/`;
}
function detailPath(kind: CatalogKind, row: CatalogRow) {
  return root(kind) + encodeURIComponent(kind === 'body-types' ? String(row.id) : String(row.slug)) + '/';
}
function validRow(row: CatalogRow) { return row && Number.isSafeInteger(row.id) && row.id > 0 && typeof row.name === 'string' && typeof row.updated_at === 'string' && Number.isFinite(Date.parse(row.updated_at)); }
async function request<T>(path: string, options: { signal?: AbortSignal; method?: string; body?: BodyInit } = {}) {
  const session = getAuthSessionVersion();
  const data = await apiRequest<T>(path, { authenticated: true, cache: 'no-store', ...options });
  if (session !== getAuthSessionVersion()) throw new Error('حساب کاربری تغییر کرده است.');
  return data;
}
export async function fetchAdminCatalog(kind: CatalogKind, query: CatalogQuery, signal: AbortSignal) {
  const params = new URLSearchParams({ page_size: '20', page: String(query.page) });
  if (query.q.trim()) params.set('q', query.q.trim());
  if (query.active) params.set('active', query.active);
  if (query.ordering) params.set('ordering', query.ordering);
  if (query.parent && kind === 'models') params.set('brand', String(query.parent));
  if (query.parent && kind === 'trims') params.set('model', String(query.parent));
  const data = await request<CatalogPage>(root(kind) + '?' + params, { signal });
  if (!data || !Array.isArray(data.results) || data.results.length > 20 || !data.results.every(validRow) || !Number.isSafeInteger(data.count) || data.count < 0) throw new Error('فهرست کاتالوگ معتبر نیست. دوباره تلاش کنید.');
  return data;
}
export async function fetchCatalogSchema(kind: CatalogKind, signal: AbortSignal) {
  const data = await request<{ actions?: { POST?: Record<string, ContentField> } }>(root(kind), { method: 'OPTIONS', signal });
  const fields = data?.actions?.POST;
  if (!fields || typeof fields !== 'object' || Array.isArray(fields) || !Object.keys(fields).length) throw new Error('فرم مدیریت کاتالوگ دریافت نشد.');
  return fields;
}
export async function reloadCatalogRecord(kind: CatalogKind, row: CatalogRow, signal: AbortSignal) {
  const data = await request<CatalogRow>(detailPath(kind, row), { signal });
  if (!validRow(data) || data.id !== row.id) throw new Error('رکورد کاتالوگ معتبر نیست.');
  return data;
}
export function saveCatalogRecord(kind: CatalogKind, row: CatalogRow | null, form: FormData) {
  if (row) {
    form.set('expected_updated_at', row.updated_at);
    for (const key of ['slug', 'brand', 'vehicle_model']) form.delete(key);
  }
  return request<CatalogRow>(row ? detailPath(kind, row) : root(kind), { method: row ? 'PATCH' : 'POST', body: form });
}
