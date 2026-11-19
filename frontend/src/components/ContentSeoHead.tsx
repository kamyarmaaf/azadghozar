'use client';

import { useEffect } from 'react';
import { apiRequest } from '@/lib/api';
import { buildPageUrl } from '@/lib/routes';
import { resolveSeo, serializeJsonLd, type ContentSeo } from '@/lib/seo';
import { useNavigation } from '@/stores/navigation';

// The app's native-history router also needs metadata updates without a reload.
export function ContentSeoHead() {
  const page = useNavigation(state => state.currentPage);
  const articleSlug = useNavigation(state => state.pageData?.articleSlug);
  const videoSlug = useNavigation(state => state.pageData?.videoSlug);
  const ready = useNavigation(state => state.isReady);
  useEffect(() => {
    if (!ready) return;
    const controller = new AbortController();
    const privatePage = /dashboard$/.test(page) || page === 'org-panel' || page === 'listing-alerts';
    const contentPage = page === 'article-detail' || page === 'video-detail';
    function meta(key: string, content: string, property = false) {
      const attribute = property ? 'property' : 'name';
      const matches = Array.from(document.head.querySelectorAll<HTMLMetaElement>(`meta[${attribute}="${key}"]`));
      matches.slice(1).forEach(item => item.remove());
      const element = matches[0] || document.createElement('meta');
      element.setAttribute(attribute, key); element.content = content;
      if (!matches[0]) document.head.append(element);
    }
    function clearContent() {
      document.querySelectorAll('link[rel="canonical"], meta[property^="og:"], meta[name^="twitter:"], #content-json-ld').forEach(item => item.remove());
    }
    function apply(data: ContentSeo) {
      clearContent();
      document.title = data.title;
      meta('description', data.description); meta('robots', data.robots);
      const link = document.createElement('link'); link.rel = 'canonical'; link.href = data.canonical; document.head.append(link);
      Object.entries({ 'og:title': data.og_title, 'og:description': data.og_description, 'og:url': data.canonical, 'og:type': data.og_type, 'og:image': data.og_image, 'og:image:alt': data.image_alt, 'og:locale': 'fa_IR' }).forEach(([key, value]) => meta(key, value, true));
      Object.entries({ 'twitter:card': 'summary_large_image', 'twitter:title': data.og_title, 'twitter:description': data.og_description, 'twitter:image': data.og_image, 'twitter:image:alt': data.image_alt }).forEach(([key, value]) => meta(key, value));
      const json = document.createElement('script'); json.id = 'content-json-ld'; json.type = 'application/ld+json'; json.textContent = serializeJsonLd(data.json_ld); document.head.append(json);
    }
    if (contentPage) {
      const path = buildPageUrl(page, { articleSlug, videoSlug });
      void apiRequest<ContentSeo>(`/content/seo/?${new URLSearchParams({ path })}`, { signal: controller.signal }).then(data => {
        if (!controller.signal.aborted) apply(resolveSeo(data, window.location.origin));
      }).catch(() => {
        if (!controller.signal.aborted) { clearContent(); document.title = 'محتوا در دسترس نیست | آزادگذر'; meta('robots', 'noindex, nofollow'); }
      });
    } else {
      clearContent(); document.title = 'آزادگذر | بازار تخصصی خودرو';
      meta('description', 'خرید، فروش و خدمات تخصصی خودروهای منطقه آزاد و واردات موقت.');
      meta('robots', privatePage ? 'noindex, nofollow' : 'index, follow');
    }
    return () => controller.abort();
  }, [page, articleSlug, videoSlug, ready]);
  return null;
}
