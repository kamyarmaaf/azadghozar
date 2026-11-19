'use client';

import React, { useState, useEffect, useRef } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Play,
  Pause,
  MapPin,
  Car,
  Zap,
  ArrowLeft,
  RefreshCw,
  Clock3,
  Truck,
  ClipboardCheck,
} from 'lucide-react';
import { OptimizedImage } from '@/components/ui/optimized-image';
import { Badge } from '@/components/ui/badge';
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from '@/components/ui/accordion';
import {
  toPersianNumber,
} from '@/lib/utils';
import { useNavigation } from '@/stores/navigation';
import { useCatalogOptions } from '@/hooks/use-catalog-options';
import { brandLabel } from '@/lib/catalog-options';
import { useAuth } from '@/stores/auth';
import { usePublicConfigurationState } from '@/hooks/use-public-configuration';
import { useFavorites } from '@/stores/favorites';
import {
  fetchVehicleListings,
  type PublicListingSummary,
} from '@/lib/listing-api';
import { ListingRail, AuctionSection, BodyTypeRail } from './PremiumHomeSections';
import premiumStyles from './premium-home.module.css';
import referenceStyles from './reference-home.module.css';
import { DealershipNetworkSection } from './DealershipNetworkSection';
import { ReferenceHero } from './ReferenceHero';
import { useContentPage } from '@/hooks/use-content-page';
import { contentDate, contentImageUrl, type ArticleSummary, type EducationalVideoSummary, type FrequentlyAskedQuestion } from '@/lib/content-api';

/* ------------------------------------------------------------------ */
/*  Live listings                                                      */
/* ------------------------------------------------------------------ */
function useHomeListings(kind: 'instant' | 'latest') {
  const [listings, setListings] = useState<PublicListingSummary[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState(false);
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    let cancelled = false;
    const controller = new AbortController();
    void fetchVehicleListings({
      signal: controller.signal,
      pageSize: kind === 'latest' ? 6 : 8,
      instantSale: kind === 'instant',
      specialSale: kind === 'latest' ? false : undefined,
      ordering: 'newest',
      summary: true,
    })
      .then((response) => {
        if (cancelled) return;
        setListings(response.results);
      })
      .catch(() => {
        if (!cancelled) { setListings([]); setError(true); }
      })
      .finally(() => {
        if (!cancelled) setIsLoading(false);
      });
    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [kind, retry]);

  return { listings, isLoading, error, reload: () => { setIsLoading(true); setError(false); setRetry(value => value + 1); } };
}

/** Mount data-heavy sections shortly before they enter the viewport. */
function DeferredHomeSection({ children, height = 420 }: { children: React.ReactNode; height?: number }) {
  const ref = useRef<HTMLDivElement>(null);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    if (!ref.current || !('IntersectionObserver' in window)) { setReady(true); return; }
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) { setReady(true); observer.disconnect(); }
    }, { rootMargin: '400px' });
    observer.observe(ref.current);
    return () => observer.disconnect();
  }, []);
  return <div ref={ref} style={ready ? undefined : { minHeight: height }}>{ready ? children : null}</div>;
}

/* ------------------------------------------------------------------ */
/*  Section Wrapper                                                    */
/* ------------------------------------------------------------------ */
function Section({ children, className = '', id }: { children: React.ReactNode; className?: string; id?: string }) {
  return (
    <section id={id} className={`container mx-auto px-6 py-14 ${referenceStyles.section} ${className}`}>
      {children}
    </section>
  );
}

function SectionTitle({ children, subtitle }: { children: React.ReactNode; subtitle?: string }) {
  return (
    <div className="mb-8">
      <h2 className="text-xl md:text-2xl font-bold text-text-primary">{children}</h2>
      {subtitle && <p className="text-sm text-text-muted mt-1.5">{subtitle}</p>}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/*  HomePage                                                           */
/* ------------------------------------------------------------------ */
export function HomePage() {
  const { settled } = usePublicConfigurationState();
  const isAuthenticated = useAuth((state) => state.isAuthenticated);
  const hasHydrated = useAuth((state) => state._hasHydrated);
  const loadFavorites = useFavorites((state) => state.loadFavorites);

  useEffect(() => {
    if (hasHydrated && isAuthenticated) {
      void loadFavorites().catch(() => undefined);
    }
  }, [hasHydrated, isAuthenticated, loadFavorites]);

  if (!settled) return <div role="status" className="flex min-h-[100svh] items-center justify-center text-sm text-muted-foreground">در حال دریافت صفحه اصلی…</div>;

  return (
    <div className={referenceStyles.home}>
      <ReferenceHero />
      <BodyStylesSection />
      <DeferredHomeSection height={470}><AuctionSection /></DeferredHomeSection>
      <DeferredHomeSection height={450}><LatestListingsSection /></DeferredHomeSection>
      <BudgetSection />
      <DeferredHomeSection height={640}><DealershipNetworkSection /></DeferredHomeSection>
      <BrandsSection />
      <DeferredHomeSection height={500}><InstantSaleSection /></DeferredHomeSection>
      <DeferredHomeSection><EducationalVideos /></DeferredHomeSection>
      <DeferredHomeSection height={500}><FAQSection /></DeferredHomeSection>
      <DeferredHomeSection><BlogSection /></DeferredHomeSection>
    </div>
  );
}

/* ================================================================== */
/*  3. Vehicle Brands                                                  */
/* ================================================================== */
const referenceBrandNames: Record<string, string> = {
  'mercedesbenz':'mercedes-benz', 'مرسدسبنز':'mercedes-benz', 'bmw':'bmw', 'بیامو':'bmw',
  'porsche':'porsche', 'پورشه':'porsche', 'toyota':'toyota', 'تویوتا':'toyota', 'lexus':'lexus', 'لکسوس':'lexus',
  'hyundai':'hyundai', 'هیوندای':'hyundai', 'kia':'kia', 'کیا':'kia', 'nissan':'nissan', 'نیسان':'nissan',
  'mitsubishi':'mitsubishi', 'میتسوبیشی':'mitsubishi', 'audi':'audi', 'آئودی':'audi', 'آودی':'audi',
  'volkswagen':'volkswagen', 'فولکسواگن':'volkswagen', 'volvo':'volvo', 'ولوو':'volvo', 'ford':'ford', 'فورد':'ford',
  'chevrolet':'chevrolet', 'شورولت':'chevrolet', 'landrover':'land-rover', 'لندروور':'land-rover',
  'rangerover':'range-rover', 'رنجروور':'range-rover', 'jeep':'jeep', 'جیپ':'jeep', 'maserati':'maserati', 'مازراتی':'maserati',
};
function referenceBrandLogo(brand: { name: string; name_fa: string; slug: string }) {
  for (const name of [brand.name, brand.name_fa, brand.slug]) {
    const file = referenceBrandNames[name?.toLowerCase().replace(/[\s\u200c-]/g, '')];
    if (file) return `/images/home-reference/brands/${file}.svg`;
  }
  return '';
}

function BrandsSection() {
  const { navigateTo } = useNavigation();
  const { brands, loading, error, reload } = useCatalogOptions();
  const shownBrands = [...brands].sort((a, b) => Number(Boolean(referenceBrandLogo(b))) - Number(Boolean(referenceBrandLogo(a))));
  const viewport = useRef<HTMLDivElement>(null);
  const [paused, setPaused] = useState(false);
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    if (!viewport.current) return;
    const observer = new IntersectionObserver(([entry]) => setVisible(entry.isIntersecting));
    observer.observe(viewport.current);
    return () => observer.disconnect();
  }, []);
  const scrollBrands = (direction: number) => {
    setPaused(true);
    const rail = viewport.current;
    if (!rail) return;
    rail.scrollBy({ left: direction * rail.clientWidth * .75, behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' });
  };

  return (
    <Section id="home-brands">
      <div className={referenceStyles.brandHeading}>
        <h2>برندهای خودرو</h2>
        <button type="button" onClick={() => navigateTo('brands')} className={referenceStyles.dealerViewAll}>مشاهده همه<ArrowLeft size={16} /></button>
      </div>
      <div className={referenceStyles.brandSlider}>
        <div ref={viewport} dir="ltr" role="region" aria-label="برندهای خودرو" className={referenceStyles.brandViewport}>
          {loading && <p dir="rtl" className="text-sm">در حال دریافت برندها...</p>}
          {error && <button type="button" onClick={reload} className="text-sm text-destructive">دریافت برندها ناموفق بود؛ تلاش دوباره</button>}
          <div className={referenceStyles.brandMarquee} data-paused={paused || !visible}>
            {[0, 1].map(group => <div key={group} className={referenceStyles.brandGroup} aria-hidden={group === 1 ? true : undefined}>
              {shownBrands.map(brand => <button key={brand.id} type="button" dir="rtl" tabIndex={group === 1 ? -1 : undefined}
                onClick={() => navigateTo('brand-detail', { brandSlug: brand.slug })} className={referenceStyles.brandItem}>
                {(brand.logo_url || referenceBrandLogo(brand)) ? <OptimizedImage src={brand.logo_url || referenceBrandLogo(brand)} alt="" width={80} height={80} sizes="80px" loading="lazy" /> : <span className={referenceStyles.brandInitial}>{brandLabel(brand).slice(0, 1)}</span>}
                <span>{brandLabel(brand)}</span>
              </button>)}
            </div>)}
          </div>
        </div>
        {brands.length > 0 && <>
          <button type="button" onClick={() => scrollBrands(-1)} aria-label="برندهای بعدی" className={`${referenceStyles.brandArrow} ${referenceStyles.dealerNext}`}><ChevronLeft size={16} /></button>
          <button type="button" onClick={() => scrollBrands(1)} aria-label="برندهای قبلی" className={`${referenceStyles.brandArrow} ${referenceStyles.dealerPrevious}`}><ChevronRight size={16} /></button>
          <button type="button" onClick={() => setPaused(value => !value)} aria-label={paused ? 'پخش حرکت برندها' : 'توقف حرکت برندها'} aria-pressed={paused} className={referenceStyles.brandPause}>{paused ? <Play size={13} /> : <Pause size={13} />}</button>
        </>}
      </div>
    </Section>
  );
}

/* ================================================================== */
/*  5. Luxury Cars by Budget                                           */
/* ================================================================== */
function BudgetSection() {
  const { navigateTo } = useNavigation();
  const budgetCategories = [
    { label: '۳ تا ۷ میلیارد', min: 3_000_000_000, max: 7_000_000_000, image: 'reference-budget-3-to-7-billion-warm-bronze' },
    { label: '۷ تا ۱۵ میلیارد', min: 7_000_000_000, max: 15_000_000_000, image: 'reference-budget-7-to-15-billion' },
    { label: '۱۵ تا ۳۰ میلیارد', min: 15_000_000_000, max: 30_000_000_000, image: 'reference-budget-15-to-30-billion' },
    { label: 'بالای ۳۰ میلیارد', min: 30_000_000_000, max: undefined, image: 'reference-budget-above-30-billion' },
  ];
  return <Section className={premiumStyles.budgetSection} id="budget-categories">
    <div className={premiumStyles.budgetHeading}><h2>خودروهای لوکس بر اساس بودجه</h2><p>خودروهای لوکس بر اساس بودجه شما</p></div>
    <div className={premiumStyles.budgetGrid}>{budgetCategories.map((category) => <button key={category.image} className={referenceStyles.budgetCard} type="button" aria-label={`مشاهده خودروهای ${category.label}`} onClick={() => navigateTo('buy', { minPrice: category.min, maxPrice: category.max })}>
      <OptimizedImage src={`/images/home-reference/${category.image}.webp`} alt={category.label} width={800} height={600} sizes="(max-width: 1023px) 50vw, 25vw" />
    </button>)}</div>
  </Section>;
}

function InstantSaleSection() {
  const { navigateTo } = useNavigation();
  const { listings, isLoading, error, reload } = useHomeListings('instant');
  return <section className={`${premiumStyles.referenceContainer} py-10 sm:py-12 lg:py-14`} id="instant-listings-home" aria-labelledby="instant-listings-title">
    <div className="mb-8 flex items-center justify-between gap-3">
      <h2 id="instant-listings-title" className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-base font-bold text-text-primary sm:text-xl md:text-2xl">
        <Zap className="size-5 text-gold-dark" aria-hidden="true" />
        فروش فوری
        <span className="border-s border-border-light ps-2 text-xs font-normal text-text-muted sm:text-sm">فرصتی محدود</span>
      </h2>
      <button type="button" onClick={() => navigateTo('instant-sale')} className="flex shrink-0 items-center gap-1 text-xs font-medium text-gold-dark transition-colors hover:text-gold sm:text-sm">مشاهده همه<ArrowLeft className="size-4" /></button>
    </div>
    <ListingRail listings={listings} loading={isLoading} error={error} onRetry={reload} kind="instant" />
  </section>;
}

/* ================================================================== */
/*  9. Body Styles                                                      */
/* ================================================================== */
function BodyStylesSection() {
  return <BodyTypeRail />;
}

/* ================================================================== */
/*  10. Latest Listings                                                 */
/* ================================================================== */
function LatestListingsSection() {
  const { navigateTo } = useNavigation();
  const { listings, isLoading, error, reload } = useHomeListings('latest');
  return <section className={`${premiumStyles.referenceContainer} py-10 sm:py-12 lg:py-14`} id="latest-listings-home" aria-labelledby="latest-listings-title">
    <div className="mb-8 flex items-center justify-between gap-3">
      <h2 id="latest-listings-title" className="text-base font-bold text-text-primary sm:text-xl md:text-2xl">تازه‌ترین خودروهای ثبت شده</h2>
      <button type="button" aria-label="مشاهده همه آگهی‌ها" onClick={() => navigateTo('buy')} className="flex shrink-0 items-center gap-1 text-xs font-medium text-gold-dark transition-colors hover:text-gold sm:text-sm">مشاهده همه<ArrowLeft className="size-4" /></button>
    </div>
    <ListingRail listings={listings} loading={isLoading} error={error} onRetry={reload} kind="latest" />
  </section>;
}

/* ================================================================== */
/*  11. Educational Videos                                              */
/* ================================================================== */
function EducationalVideos() {
  const { navigateTo } = useNavigation();
  const { data, loading, error, reload } = useContentPage<EducationalVideoSummary>('videos', { pageSize: 6 });

  return (
    <section id="home-videos" aria-labelledby="home-videos-title" className={`${premiumStyles.referenceContainer} py-10 sm:py-12 lg:py-14`}>
      <div className={referenceStyles.videoHeading}>
        <h2 id="home-videos-title">ویدیوهای آموزشی</h2>
        <button
          type="button"
          onClick={() => navigateTo('videos')}
          className="flex shrink-0 items-center gap-1 text-xs font-medium text-gold-dark transition-colors hover:text-gold sm:text-sm"
        >
          مشاهده همه
          <ArrowLeft className="size-4" />
        </button>
      </div>
      <div className="relative">
        <div className={referenceStyles.videoTrack}>
          {loading && <p role="status" className="py-6 text-sm">در حال دریافت ویدیوها...</p>}
          {error && <button type="button" onClick={reload} className="py-6 text-sm text-destructive">دریافت ویدیوها ناموفق بود؛ تلاش دوباره</button>}
          {!loading && !error && !data?.results.length && <p className="py-6 text-sm text-text-muted">ویدیوی منتشرشده‌ای وجود ندارد.</p>}
          {data?.results.map((video) => (
            <button
              type="button"
              key={video.id}
              onClick={() => navigateTo('video-detail', { videoSlug: video.slug })}
              className={referenceStyles.videoCard}
            >
              <div className={referenceStyles.videoImage}>
                {video.thumbnail_url && <OptimizedImage
                  src={contentImageUrl(video.thumbnail_url)}
                  alt={video.image_alt || video.title}
                  width={576}
                  height={320}
                  loading="lazy"
                  sizes="(min-width: 1024px) 25vw, 50vw"
                  className="w-full h-full object-cover"
                />}
                <div className={referenceStyles.videoPlay} aria-hidden="true">
                  <div className="w-12 h-12 rounded-full bg-white/90 flex items-center justify-center">
                    <Play className="size-5 text-brand mr-[-2px]" />
                  </div>
                </div>
                {video.duration && <span className={referenceStyles.videoDuration}>{toPersianNumber(video.duration)}</span>}
              </div>
              <div className={referenceStyles.videoDetails}>
                <h3>{video.title}</h3>
                <div className={referenceStyles.videoMeta}>
                  <span>{video.category_label}</span>
                  <span>•</span>
                  <span>{toPersianNumber(video.view_count)} بازدید</span>
                </div>
              </div>
            </button>
          ))}
        </div>
      </div>
    </section>
  );
}

/* ================================================================== */
/*  12. FAQ Section                                                     */
/* ================================================================== */
function FAQSection() {
  const faqIcons = [Car, MapPin, RefreshCw, Clock3, Truck, ClipboardCheck];
  const { navigateTo } = useNavigation();
  const { data, loading, error, reload } = useContentPage<FrequentlyAskedQuestion>('faqs', { pageSize: 6 });
  const visibleFaqs = data?.results ?? [];

  return (
    <Section className="rounded-none border-0 bg-[#F7F5F0] !py-8 shadow-none outline-none sm:!py-10">
      <div dir="ltr" className="grid items-start gap-6 md:grid-cols-[minmax(220px,32fr)_minmax(0,68fr)] md:gap-7 lg:grid-cols-[minmax(260px,32fr)_minmax(0,68fr)] lg:gap-10 xl:gap-14">
        <aside dir="rtl" className="relative flex flex-col overflow-hidden px-1 pb-1 text-right md:min-h-[444px] lg:pt-1">
          <div className="relative z-10">
            <h2 className="mt-4 text-4xl font-black leading-[1.08] tracking-tight text-[#183B56] sm:text-5xl lg:text-[48px]">
              سوالات
              <span className="mt-1 block text-[#B48A53]">متداول</span>
            </h2>
            <p className="mt-4 max-w-[310px] text-sm leading-7 text-[#868F93] sm:text-base sm:leading-8">
              پاسخ سریع به پرسش‌های شما درباره خدمات آزادگذر
            </p>
            <button type="button" onClick={() => navigateTo('faq')} className="mt-4 inline-flex items-center gap-2 text-sm font-semibold text-gold-dark">مشاهده همه <ArrowLeft className="size-4" /></button>
          </div>

          <div className="pointer-events-none absolute inset-x-0 bottom-0 hidden h-[230px] md:block lg:h-[250px]" aria-hidden="true">
            <span className="absolute bottom-[-12%] left-[-18%] size-[250px] rounded-full border border-[#C8A06A]/38 lg:size-[280px]" />
            <span className="absolute bottom-[-9%] left-[-28%] size-[220px] rounded-full bg-white/55 lg:size-[250px]" />
            <OptimizedImage
              src="/images/home-reference/faq-car.webp"
              alt=""
              fill
              sizes="(min-width: 1024px) 32vw, 40vw"
              className="z-10 object-contain object-left-bottom drop-shadow-[0_20px_22px_rgba(40,35,29,0.16)]"
            />
          </div>
        </aside>

        <div dir="rtl" className="relative min-w-0">
          <span aria-hidden="true" className="absolute bottom-8 right-8 top-8 hidden w-px bg-[#C8A06A]/50 sm:block" />
          {loading && <p role="status" className="py-4 text-sm">در حال دریافت سؤال‌ها...</p>}
          {error && <button type="button" onClick={reload} className="py-4 text-sm text-destructive">دریافت سؤال‌ها ناموفق بود؛ تلاش دوباره</button>}
          {!loading && !error && !visibleFaqs.length && <p className="py-4 text-sm text-text-muted">سؤالی منتشر نشده است.</p>}
          <Accordion type="single" collapsible className="relative z-10 space-y-[10px] sm:space-y-3">
            {visibleFaqs.map((faq, i) => {
              const isNavy = i % 2 === 0;
              const Icon = faqIcons[i % faqIcons.length];

              return (
                <AccordionItem
                  key={faq.id}
                  value={String(faq.id)}
                  className="group/faq relative overflow-visible border-0"
                >
                  <div className="relative overflow-hidden rounded-[18px] border border-[#E7E3DC]/90 bg-[#FFFEFC] shadow-[0_3px_12px_rgba(57,45,33,0.035)] transition-[border-color,box-shadow] duration-300 group-data-[state=open]/faq:border-[#C8A06A]/45 group-data-[state=open]/faq:shadow-[0_4px_14px_rgba(57,45,33,0.045)]">
                    <AccordionTrigger
                      dir="ltr"
                      className="min-h-[54px] min-w-0 flex-row-reverse items-center gap-0 p-0 text-[#183B56] hover:no-underline focus-visible:ring-[#C8A06A]/55 sm:min-h-[64px] [&>svg]:mx-2 [&>svg]:box-content [&>svg]:size-4 [&>svg]:shrink-0 [&>svg]:rounded-full [&>svg]:border [&>svg]:border-[#E7E3DC] [&>svg]:p-[9px] [&>svg]:text-[#9b7448] sm:[&>svg]:ml-3"
                    >
                      <span dir="rtl" className="flex min-w-0 flex-1 self-stretch items-center">
                        <span className={`flex w-[52px] shrink-0 items-center justify-center self-stretch rounded-r-[17px] text-white sm:w-16 ${isNavy ? 'bg-[#183B56]' : 'bg-[#C8A06A]'}`}>
                          <Icon className="size-[18px] sm:size-[22px]" strokeWidth={1.65} aria-hidden="true" />
                        </span>
                        <span className="min-w-0 flex-1 px-2 py-[10px] text-right text-[13px] font-semibold leading-[17px] text-[#183B56] sm:px-3 sm:text-[15px] sm:leading-5">
                          {faq.question}
                        </span>
                      </span>
                    </AccordionTrigger>
                    <AccordionContent className="border-t border-[#E7E3DC]/70 pb-4 pl-4 pr-[60px] pt-3 text-right text-[13px] leading-7 text-[#6F7B83] sm:pr-20 sm:text-sm">
                      {faq.answer}
                    </AccordionContent>
                  </div>

                  {i < visibleFaqs.length - 1 && (
                    <span aria-hidden="true" className="absolute -bottom-[11px] right-[27px] z-20 hidden size-[10px] rounded-full border-2 border-[#F7F5F0] bg-[#C8A06A] sm:block" />
                  )}
                </AccordionItem>
              );
            })}
          </Accordion>
        </div>
      </div>
    </Section>
  );
}

/* ================================================================== */
/*  13. Blog Section                                                    */
/* ================================================================== */
function BlogSection() {
  const { navigateTo } = useNavigation();
  const { data, loading, error, reload } = useContentPage<ArticleSummary>('articles', { pageSize: 3 });

  return (
    <Section>
      <div className="flex items-center justify-between mb-8">
        <SectionTitle>مجله خودرو آزاد گذر</SectionTitle>
        <button
          onClick={() => navigateTo('blog')}
          className="text-sm text-gold-dark hover:text-gold font-medium flex items-center gap-1 transition-colors"
        >
          مشاهده همه
          <ArrowLeft className="size-4" />
        </button>
      </div>
      {loading && <p role="status" className="py-4 text-sm">در حال دریافت مقاله‌ها...</p>}
      {error && <button type="button" onClick={reload} className="py-4 text-sm text-destructive">دریافت مقاله‌ها ناموفق بود؛ تلاش دوباره</button>}
      {!loading && !error && !data?.results.length && <p className="py-4 text-sm text-text-muted">مقاله‌ای منتشر نشده است.</p>}
      <div className="flex snap-x snap-mandatory gap-3 overflow-x-auto overscroll-x-contain pb-3 scrollbar-hide lg:gap-4">
        {data?.results.map((article) => (
          <button
            key={article.id}
            onClick={() => navigateTo('article-detail', { articleSlug: article.slug })}
            className="group flex w-[85%] flex-none snap-start flex-col overflow-hidden rounded-xl border border-border-light bg-white text-right hover-lift sm:w-[calc((100%_-_0.75rem)/2)] lg:w-[calc((100%_-_2rem)/3)]"
          >
            <div className="relative h-48 w-full shrink-0 overflow-hidden bg-warm-gray">
              {article.cover_image_url && <OptimizedImage
                src={contentImageUrl(article.cover_image_url)}
                alt={article.image_alt || article.title}
                width={800}
                height={480}
                sizes="(max-width: 639px) 85vw, (max-width: 1023px) 50vw, 33vw"
                className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
              />}
              <div className="absolute top-2.5 right-2.5">
                <Badge className="bg-white/90 text-text-primary text-[10px] px-2.5 py-0.5 rounded-md font-medium border-0">
                  {article.category_label}
                </Badge>
              </div>
            </div>
            <div className="flex w-full flex-1 flex-col p-4">
              <h3 className="text-sm font-semibold text-text-primary line-clamp-2 leading-6 mb-2">
                {article.title}
              </h3>
              <p className="text-xs text-text-muted line-clamp-2 leading-5 mb-3">
                {article.summary}
              </p>
              <div className="mt-auto flex items-center justify-between text-[11px] text-text-muted">
                <span>{contentDate(article.published_at)}</span>
                <span>{article.read_time} مطالعه</span>
              </div>
            </div>
          </button>
        ))}
      </div>
    </Section>
  );
}
