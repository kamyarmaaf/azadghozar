export interface ContentSeo {
  title: string;
  description: string;
  canonical: string;
  robots: string;
  og_title: string;
  og_description: string;
  og_image: string;
  image_alt: string;
  og_type: 'article' | 'video.other' | 'website';
  json_ld: unknown[];
}

export function isSeoDetailPath(path: string) {
  return /^\/(magazine|blog|videos|cars|galleries|agencies|dealerships|brands|auctions)\/[^/]+\/?$/.test(path);
}

export const PRIVATE_ROBOTS = 'noindex, nofollow';

export function isPrivateSeoPath(path: string) {
  // Mirror apps/content/indexing.py; shared route cases test both implementations.
  let pathname = path.split(/[?#]/, 1)[0];
  try { pathname = decodeURIComponent(pathname); } catch { /* Keep malformed paths inert. */ }
  pathname = pathname.replace(/\/{2,}/g, '/');
  return /^\/(dashboard|organization|alerts|wallet|login|register|forgot-password|account-type|sell|favorites|compare|smart-id|newsletter|resource-not-found)(\/|$)/.test(pathname)
    || /^\/auctions\/preview(\/|$)/.test(pathname) || /^\/cars\/[^/]+\/edit(\/|$)/.test(pathname);
}

export function isContentSeo(value: unknown): value is ContentSeo {
  if (!value || typeof value !== 'object') return false;
  const data = value as Record<string, unknown>;
  return ['title', 'description', 'canonical', 'robots', 'og_title', 'og_description', 'og_image', 'image_alt'].every(key => typeof data[key] === 'string')
    && ['article', 'video.other', 'website'].includes(String(data.og_type)) && Array.isArray(data.json_ld);
}

export function resolveSeo(data: ContentSeo, origin: string): ContentSeo {
  const urlKeys = new Set(['url', '@id', 'mainEntityOfPage', 'item', 'image', 'logo', 'thumbnailUrl', 'contentUrl', 'canonical', 'og_image']);
  function resolve(value: unknown, key = ''): unknown {
    if (Array.isArray(value)) return value.map(item => resolve(item, key));
    if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, resolve(v, k)]));
    return typeof value === 'string' && value.startsWith('/') && urlKeys.has(key) ? new URL(value, origin).href : value;
  }
  return resolve(data) as ContentSeo;
}

export function serializeJsonLd(data: unknown): string {
  return JSON.stringify(data).replace(/</g, '\\u003c');
}
