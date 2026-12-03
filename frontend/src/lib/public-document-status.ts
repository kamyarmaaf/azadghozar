import { isPrivateSeoPath, isSeoDetailPath } from './seo';

export type PublicDocumentStatus = 'skip' | 'available' | 'missing' | 'unavailable';

export async function publicDocumentStatus(path: string, origin: string): Promise<PublicDocumentStatus> {
  if (!isSeoDetailPath(path) || isPrivateSeoPath(path)) return 'skip';
  try {
    const configured = process.env.API_INTERNAL_BASE_URL || process.env.NEXT_PUBLIC_API_BASE_URL || 'http://localhost:8000/api/v1';
    const api = new URL(configured, origin).href.replace(/\/$/, '');
    const response = await fetch(`${api}/content/availability/?${new URLSearchParams({ path })}`, {
      cache: 'no-store', signal: AbortSignal.timeout(3000),
    });
    if (response.status === 404) {
      const missing: unknown = await response.json();
      // An unknown/misconfigured upstream route can also return 404. Require the
      // availability endpoint's explicit answer before declaring a record absent.
      return missing && typeof missing === 'object' && 'available' in missing && missing.available === false ? 'missing' : 'unavailable';
    }
    if (!response.ok) return 'unavailable';
    const body: unknown = await response.json();
    return body && typeof body === 'object' && 'available' in body && body.available === true ? 'available' : 'unavailable';
  } catch { return 'unavailable'; }
}

export function unavailableDocumentHtml() {
  return '<!doctype html><html lang="fa" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow"><title>سرویس موقتاً در دسترس نیست | آزادگذر</title><style>body{margin:0;background:#f7f5f0;color:#183b56;font:16px Tahoma,Arial,sans-serif;line-height:2}main{box-sizing:border-box;max-width:600px;margin:12vh auto;padding:32px;background:white;border:1px solid #e6e0d8;border-radius:24px}a{display:inline-block;padding:9px 20px;margin:8px 0 0 12px;border-radius:12px;background:#183b56;color:white;text-decoration:none}p{color:#626d78}@media(max-width:640px){main{margin:8vh 16px;padding:24px}}</style></head><body><main><p>آزادگذر · خطای موقت ۵۰۳</p><h1>سرویس موقتاً در دسترس نیست</h1><p>وجود این صفحه هنوز قابل بررسی نیست. کمی بعد دوباره تلاش کنید.</p><a href="">تلاش دوباره</a><a href="/">صفحه اصلی</a></main></body></html>';
}
