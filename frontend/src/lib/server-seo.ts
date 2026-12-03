import { cache } from 'react';
import { headers } from 'next/headers';
import type { Metadata } from 'next';
import { isContentSeo, isPrivateSeoPath, isSeoDetailPath, resolveSeo, type ContentSeo } from './seo';

export const readServerSeo = cache(async (path: string): Promise<ContentSeo | null> => {
  if (!isSeoDetailPath(path) || isPrivateSeoPath(path)) return null;
  try {
    const requestHeaders = await headers();
    const host = requestHeaders.get('host') || 'localhost:3002';
    const protocol = requestHeaders.get('x-forwarded-proto') === 'https' ? 'https' : 'http';
    const origin = process.env.NEXT_PUBLIC_SITE_URL || `${protocol}://${host}`;
    const configuredApi = process.env.API_INTERNAL_BASE_URL || process.env.NEXT_PUBLIC_API_BASE_URL || 'http://localhost:8000/api/v1';
    const api = new URL(configuredApi, origin).href.replace(/\/$/, '');
    const response = await fetch(`${api}/content/seo/?${new URLSearchParams({ path })}`, { cache: 'no-store', signal: AbortSignal.timeout(5000) });
    if (!response.ok) return null;
    const data: unknown = await response.json();
    return isContentSeo(data) ? resolveSeo(data, origin) : null;
  } catch { return null; }
});

export function contentMetadata(data: ContentSeo): Metadata {
  return {
    title: data.title, description: data.description,
    alternates: { canonical: data.canonical }, robots: data.robots,
    openGraph: { title: data.og_title, description: data.og_description, url: data.canonical, type: data.og_type,
      locale: 'fa_IR', images: data.og_image ? [{ url: data.og_image, alt: data.image_alt }] : [] },
    twitter: { card: 'summary_large_image', title: data.og_title, description: data.og_description, images: data.og_image ? [{ url: data.og_image, alt: data.image_alt }] : [] },
  };
}
