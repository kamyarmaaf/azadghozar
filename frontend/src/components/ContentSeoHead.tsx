'use client';

import { useEffect } from 'react';
import { apiRequest } from '@/lib/api';
import { buildPageUrl } from '@/lib/routes';
import { isContentSeo, isPrivateSeoPath, isSeoDetailPath, PRIVATE_ROBOTS, resolveSeo, serializeJsonLd, type ContentSeo } from '@/lib/seo';
import { useNavigation } from '@/stores/navigation';

// The app's native-history router also needs metadata updates without a reload.
export function ContentSeoHead() {
  const page = useNavigation(state => state.currentPage);
  const path = useNavigation(state => buildPageUrl(state.currentPage, state.pageData || {}).split('?')[0]);
  const ready = useNavigation(state => state.isReady);
  const locationVersion = useNavigation(state => state.locationVersion);
  useEffect(() => {
    if (!ready) return;
    const controller = new AbortController();
    // Unknown/encoded personal paths can resolve to the home component in the
    // native router. Their actual document URL must still remain noindex.
    const privatePage = isPrivateSeoPath(path) || isPrivateSeoPath(window.location.pathname);
    const contentPage = isSeoDetailPath(path) && !privatePage;
    function meta(key: string, content: string, property = false) {
      const attribute = property ? 'property' : 'name';
      const matches = Array.from(document.querySelectorAll<HTMLMetaElement>(`meta[${attribute}="${key}"]`));
      matches.slice(1).forEach(item => item.remove());
      const element = matches[0] || document.createElement('meta');
      element.setAttribute(attribute, key); element.content = content;
      document.head.append(element);
    }
    function clearContent() {
      document.querySelectorAll('link[rel="canonical"], meta[property^="og:"], meta[name^="twitter:"], meta[name="googlebot"], meta[name="bingbot"], #content-json-ld').forEach(item => item.remove());
    }
    function apply(data: ContentSeo) {
      clearContent();
      document.title = data.title;
      document.querySelectorAll('title').forEach((element, index) => { if (index) element.remove(); });
      meta('description', data.description); meta('robots', data.robots);
      const link = document.createElement('link'); link.rel = 'canonical'; link.href = data.canonical; document.head.append(link);
      Object.entries({ 'og:title': data.og_title, 'og:description': data.og_description, 'og:url': data.canonical, 'og:type': data.og_type, 'og:image': data.og_image, 'og:image:alt': data.image_alt, 'og:locale': 'fa_IR' }).forEach(([key, value]) => meta(key, value, true));
      Object.entries({ 'twitter:card': 'summary_large_image', 'twitter:title': data.og_title, 'twitter:description': data.og_description, 'twitter:image': data.og_image, 'twitter:image:alt': data.image_alt }).forEach(([key, value]) => meta(key, value));
      const json = document.createElement('script'); json.id = 'content-json-ld'; json.type = 'application/ld+json'; json.textContent = serializeJsonLd(data.json_ld); document.head.append(json);
    }
    if (contentPage) {
      const currentCanonical = document.querySelector<HTMLLinkElement>('link[rel="canonical"]');
      if (!currentCanonical || new URL(currentCanonical.href).pathname !== path) {
        clearContent(); document.title = 'در حال دریافت اطلاعات صفحه | آزادگذر'; meta('description', ''); meta('robots', 'noindex, nofollow');
      }
      void apiRequest<ContentSeo>(`/content/seo/?${new URLSearchParams({ path })}`, { signal: controller.signal, cache: 'no-store' }).then(data => {
        if (!isContentSeo(data)) throw new Error('پاسخ سئوی صفحه معتبر نیست.');
        if (!controller.signal.aborted) apply(resolveSeo(data, process.env.NEXT_PUBLIC_SITE_URL || window.location.origin));
      }).catch(() => {
        if (!controller.signal.aborted) { clearContent(); document.title = 'صفحه در دسترس نیست | آزادگذر'; meta('description', 'اطلاعات عمومی این صفحه در دسترس نیست.'); meta('robots', 'noindex, nofollow'); }
      });
    } else {
      clearContent(); document.title = 'آزادگذر | بازار تخصصی خودرو';
      meta('description', 'خرید، فروش و خدمات تخصصی خودروهای منطقه آزاد و واردات موقت.');
      meta('robots', privatePage ? PRIVATE_ROBOTS : 'index, follow');
    }
    return () => controller.abort();
  }, [page, path, ready, locationVersion]);
  return null;
}
