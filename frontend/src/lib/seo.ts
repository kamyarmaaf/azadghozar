export interface ContentSeo {
  title: string;
  description: string;
  canonical: string;
  robots: string;
  og_title: string;
  og_description: string;
  og_image: string;
  image_alt: string;
  og_type: 'article' | 'video.other';
  json_ld: unknown[];
}

export function resolveSeo(data: ContentSeo, origin: string): ContentSeo {
  const urlKeys = new Set(['url', '@id', 'mainEntityOfPage', 'item', 'image', 'thumbnailUrl', 'contentUrl', 'canonical', 'og_image']);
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
