'use client';

import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  ShieldCheck,
  Play,
  Pause,
  MapPin,
  Search,
  Car,
  Zap,
  Award,
  ArrowLeft,
  Filter,
  X,
  ChevronDown,
  Check,
  RotateCcw,
  Loader2,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { OptimizedImage } from '@/components/ui/optimized-image';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from '@/components/ui/accordion';
import {
  Popover,
  PopoverTrigger,
  PopoverContent,
} from '@/components/ui/popover';
import {
  toPersianNumber,
  cn,
} from '@/lib/utils';
import {
  cities,
} from '@/lib/mock-data';
import { useNavigation } from '@/stores/navigation';
import { useCatalogOptions } from '@/hooks/use-catalog-options';
import { brandLabel } from '@/lib/catalog-options';
import { useAuth } from '@/stores/auth';
import { useFavorites } from '@/stores/favorites';
import {
  fetchVehicleListings,
  type PublicListingSummary,
} from '@/lib/listing-api';
import { ListingRail, AuctionSection, SmartIdentitySection, BodyTypeRail } from './PremiumHomeSections';
import premiumStyles from './premium-home.module.css';
import referenceStyles from './reference-home.module.css';
import { ReferenceHero } from './ReferenceHero';
import { PublicListingCard } from '@/components/vehicle/PublicListingCard';
import { useContentPage } from '@/hooks/use-content-page';
import { contentDate, contentImageUrl, type ArticleSummary, type EducationalVideoSummary, type FrequentlyAskedQuestion } from '@/lib/content-api';
import {
  fetchBusinesses,
  type BusinessKind,
  type BusinessProfile,
} from '@/lib/business-api';

/* ------------------------------------------------------------------ */
/*  Horizontal Scroll Hook                                             */
/* ------------------------------------------------------------------ */
function useHorizontalScroll() {
  const ref = useRef<HTMLDivElement>(null);
  const scroll = (dir: 'left' | 'right') => {
    if (!ref.current) return;
    const amount = 300;
    ref.current.scrollBy({ left: dir === 'left' ? -amount : amount, behavior: 'smooth' });
  };
  return { ref, scroll };
}

/* ------------------------------------------------------------------ */
/*  Live listings                                                      */
/* ------------------------------------------------------------------ */
function useHomeListings(kind: 'instant' | 'special' | 'latest') {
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
      instantSale: kind === 'latest' ? false : kind === 'instant' ? true : undefined,
      specialSale: kind === 'latest' ? false : kind === 'special' ? true : undefined,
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

function useHomeBusinesses(kind: BusinessKind) {
  const [businesses, setBusinesses] = useState<BusinessProfile[]>([]);
  useEffect(() => {
    let active = true;
    void fetchBusinesses({ kind, pageSize: 8 })
      .then((page) => { if (active) setBusinesses(page.results); })
      .catch(() => undefined);
    return () => { active = false; };
  }, [kind]);
  return businesses;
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
  const isAuthenticated = useAuth((state) => state.isAuthenticated);
  const hasHydrated = useAuth((state) => state._hasHydrated);
  const loadFavorites = useFavorites((state) => state.loadFavorites);

  useEffect(() => {
    if (hasHydrated && isAuthenticated) {
      void loadFavorites().catch(() => undefined);
    }
  }, [hasHydrated, isAuthenticated, loadFavorites]);

  return (
    <div className={referenceStyles.home}>
      <ReferenceHero />
      <SmartSearch />
      <BodyStylesSection />
      <AuctionSection />
      <DeferredHomeSection height={450}><LatestListingsSection /></DeferredHomeSection>
      <BudgetSection />
      <DeferredHomeSection><TrustedDealerships /></DeferredHomeSection>
      <BrandsSection />
      <DeferredHomeSection height={500}><InstantSaleSection /></DeferredHomeSection>
      <DeferredHomeSection><TrustedGalleries /></DeferredHomeSection>
      <DeferredHomeSection height={500}><SpecialOffersSection /></DeferredHomeSection>
      <SmartIdentitySection />
      <DeferredHomeSection><EducationalVideos /></DeferredHomeSection>
      <DeferredHomeSection height={500}><FAQSection /></DeferredHomeSection>
      <DeferredHomeSection><BlogSection /></DeferredHomeSection>
    </div>
  );
}

/* ================================================================== */
/*  1. Hero Slider                                                     */
/* ================================================================== */
function OptionRow({ label, selected, onClick }: { label: string; selected: boolean; onClick: (v: string) => void }) {
  return (
    <button
      type="button"
      onClick={() => onClick(label)}
      className={cn(
        'flex items-center justify-between w-full px-3 py-2 text-sm rounded-lg transition-colors cursor-pointer',
        selected
          ? 'bg-brand/5 text-brand font-medium'
          : 'text-text-secondary hover:text-text-primary hover:bg-muted'
      )}
    >
      <span>{label}</span>
      {selected && <Check className="size-4 text-brand" />}
    </button>
  );
}
/* ---- reusable multi-select option row ---- */
function MultiOptionRow({ label, selected, onClick }: { label: string; selected: boolean; onClick: (v: string) => void }) {
  return (
    <button
      type="button"
      onClick={() => onClick(label)}
      className={cn(
        'flex items-center gap-2.5 w-full px-3 py-2 text-sm rounded-lg transition-colors cursor-pointer',
        selected
          ? 'bg-brand/5 text-brand font-medium'
          : 'text-text-secondary hover:text-text-primary hover:bg-muted'
      )}
    >
      <div
        className={cn(
          'w-4 h-4 rounded-[4px] border-2 flex items-center justify-center shrink-0 transition-colors',
          selected ? 'bg-brand border-brand' : 'border-border-light'
        )}
      >
        {selected && <Check className="size-3 text-white" />}
      </div>
      <span className="truncate">{label}</span>
    </button>
  );
}
/* ---- filter trigger button ---- */
function FilterTrigger({ label, count, children }: { label: string; count?: number; children: React.ReactNode }) {
  return (
    <Popover>
      <PopoverTrigger asChild>
        <button
          type="button"
          className={cn(
            'h-9 px-3 text-xs rounded-lg transition-colors border flex items-center gap-1.5 whitespace-nowrap',
            count && count > 0
              ? 'bg-brand/5 text-brand border-brand/20 font-medium'
              : 'bg-muted/50 text-text-secondary border-border-light hover:bg-muted hover:text-text-primary'
          )}
        >
          <span>{label}</span>
          {count && count > 0 && (
            <span className="bg-brand text-white text-[10px] min-w-[16px] h-4 rounded-full flex items-center justify-center px-1">
              {toPersianNumber(count)}
            </span>
          )}
          <ChevronDown className="size-3 opacity-60" />
        </button>
      </PopoverTrigger>
      <PopoverContent
        align="start"
        side="bottom"
        sideOffset={6}
        className="bg-white border-border-light shadow-premium-lg rounded-xl p-2 min-w-[200px] max-h-64 overflow-y-auto"
      >
        {children}
      </PopoverContent>
    </Popover>
  );
}

/* ================================================================== */
/*  2. Smart Search                                                     */
/* ================================================================== */
function SmartSearch() {
  const { navigateTo } = useNavigation();
  const { brands, bodyTypes, loading: catalogLoading, error: catalogError, reload: reloadCatalog } = useCatalogOptions();
  const [query, setQuery] = useState('');

  /* ---- filter state ---- */
  const [selectedBrands, setSelectedBrands] = useState<string[]>([]);
  const [selectedPrice, setSelectedPrice] = useState<string | null>(null);
  const [selectedYear, setSelectedYear] = useState<string | null>(null);
  const [selectedMileage, setSelectedMileage] = useState<string | null>(null);
  const [selectedBodyTypes, setSelectedBodyTypes] = useState<string[]>([]);
  const [selectedCity, setSelectedCity] = useState<string | null>(null);

  const toggleBrand = (name: string) =>
    setSelectedBrands((p) => (p.includes(name) ? p.filter((b) => b !== name) : [...p, name]));
  const toggleBodyType = (name: string) =>
    setSelectedBodyTypes((p) => (p.includes(name) ? p.filter((b) => b !== name) : [...p, name]));

  const clearAll = () => {
    setSelectedBrands([]);
    setSelectedPrice(null);
    setSelectedYear(null);
    setSelectedMileage(null);
    setSelectedBodyTypes([]);
    setSelectedCity(null);
  };

  const activeCount =
    selectedBrands.length +
    (selectedPrice ? 1 : 0) +
    (selectedYear ? 1 : 0) +
    (selectedMileage ? 1 : 0) +
    selectedBodyTypes.length +
    (selectedCity ? 1 : 0);

  const handleSearch = (e: React.FormEvent) => {
    e.preventDefault();
    navigateTo('buy', {
      search: query.trim() || undefined,
      brands: selectedBrands.length > 0 ? selectedBrands : undefined,
      priceRange: selectedPrice || undefined,
      yearRange: selectedYear || undefined,
      mileageRange: selectedMileage || undefined,
      bodyTypes: selectedBodyTypes.length > 0 ? selectedBodyTypes : undefined,
      city: selectedCity || undefined,
    });
  };

  const priceOptions = [
    'تا ۵ میلیارد',
    '۵ تا ۱۰ میلیارد',
    '۱۰ تا ۲۰ میلیارد',
    '۲۰ تا ۳۰ میلیارد',
    'بالای ۳۰ میلیارد',
  ];
  const yearOptions = [
    '۲۰۲۴ و بالاتر',
    '۲۰۲۲ تا ۲۰۲۳',
    '۲۰۲۰ تا ۲۰۲۱',
    '۲۰۱۸ تا ۲۰۱۹',
    '۲۰۱۵ تا ۲۰۱۷',
    'قبل از ۲۰۱۵',
  ];
  const mileageOptions = [
    'صفر کیلومتر',
    'تا ۱۰,۰۰۰ کیلومتر',
    '۱۰,۰۰۰ تا ۵۰,۰۰۰ کیلومتر',
    '۵۰,۰۰۰ تا ۱۰۰,۰۰۰ کیلومتر',
    'بالای ۱۰۰,۰۰۰ کیلومتر',
  ];

  return (
    <div className="relative z-20 container mx-auto px-4 sm:px-6 py-5"><div className="mb-3 flex justify-end"><button type="button" className="text-xs text-brand flex items-center gap-2" onClick={() => navigateTo('buy')}>مشاهده همه آگهی‌ها <ArrowLeft size={14} /></button></div>
      <form
        onSubmit={handleSearch}
        className="bg-white rounded-2xl shadow-premium-lg border border-border-light p-3 sm:p-4"
      >
        {/* Row 1: Search input */}
        <div className="flex items-center gap-2">
          <div className="relative flex-1">
            <Search className="absolute right-3.5 top-1/2 -translate-y-1/2 size-5 text-text-muted" />
            <Input
              type="text"
              placeholder="نام خودرو، برند یا مدل را جستجو کنید..."
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              className="h-11 pr-10 border-transparent bg-muted/50 text-sm placeholder:text-text-muted focus-visible:border-brand focus-visible:ring-1 focus-visible:ring-brand/10 rounded-lg"
            />
          </div>
          <button
            type="submit"
            className="h-11 px-6 bg-brand hover:bg-brand-light text-white font-medium text-sm rounded-lg transition-colors flex items-center gap-2"
          >
            <Search className="size-4" />
            <span className="hidden sm:inline">جستجو</span>
          </button>
        </div>

        {/* Row 2: Filter dropdowns */}
        <div className="mt-3 pt-3 border-t border-border-light flex flex-wrap items-center gap-2">
          <span className="text-xs text-text-muted flex items-center gap-1 ml-1">
            <Filter className="size-3.5" />
            فیلترها:
          </span>

          <FilterTrigger label="برند" count={selectedBrands.length}>
            <div className="space-y-0.5">
              {catalogLoading && <p className="p-2 text-xs">در حال دریافت برندها...</p>}
              {catalogError && <button type="button" onClick={reloadCatalog} className="p-2 text-xs text-destructive">تلاش دوباره</button>}
              {brands.map((b) => (
                <MultiOptionRow key={b.id} label={brandLabel(b)} selected={selectedBrands.includes(brandLabel(b))} onClick={toggleBrand} />
              ))}
            </div>
          </FilterTrigger>

          <FilterTrigger label="قیمت" count={selectedPrice ? 1 : 0}>
            <div className="space-y-0.5">
              {priceOptions.map((p) => (
                <OptionRow key={p} label={p} selected={selectedPrice === p} onClick={(v) => setSelectedPrice(selectedPrice === v ? null : v)} />
              ))}
            </div>
          </FilterTrigger>

          <FilterTrigger label="سال" count={selectedYear ? 1 : 0}>
            <div className="space-y-0.5">
              {yearOptions.map((y) => (
                <OptionRow key={y} label={y} selected={selectedYear === y} onClick={(v) => setSelectedYear(selectedYear === v ? null : v)} />
              ))}
            </div>
          </FilterTrigger>

          <FilterTrigger label="کارکرد" count={selectedMileage ? 1 : 0}>
            <div className="space-y-0.5">
              {mileageOptions.map((m) => (
                <OptionRow key={m} label={m} selected={selectedMileage === m} onClick={(v) => setSelectedMileage(selectedMileage === v ? null : v)} />
              ))}
            </div>
          </FilterTrigger>

          <FilterTrigger label="نوع بدنه" count={selectedBodyTypes.length}>
            <div className="space-y-0.5">
              {catalogLoading && <p className="p-2 text-xs">در حال دریافت انواع بدنه...</p>}
              {catalogError && <button type="button" onClick={reloadCatalog} className="p-2 text-xs text-destructive">تلاش دوباره</button>}
              {bodyTypes.slice(0, 7).map((bt) => (
                <MultiOptionRow key={bt} label={bt} selected={selectedBodyTypes.includes(bt)} onClick={toggleBodyType} />
              ))}
            </div>
          </FilterTrigger>

          <FilterTrigger label="شهر" count={selectedCity ? 1 : 0}>
            <div className="space-y-0.5">
              {cities.map((c) => (
                <OptionRow key={c} label={c} selected={selectedCity === c} onClick={(v) => setSelectedCity(selectedCity === v ? null : v)} />
              ))}
            </div>
          </FilterTrigger>

          {activeCount > 0 && (
            <button
              type="button"
              onClick={clearAll}
              className="mr-auto h-9 px-3 text-xs text-danger hover:text-danger/80 hover:bg-red-50 rounded-lg transition-colors flex items-center gap-1.5"
            >
              <RotateCcw className="size-3" />
              پاک کردن فیلترها
            </button>
          )}
        </div>

        {/* Row 3: Active filter tags */}
        {activeCount > 0 && (
          <div className="mt-2.5 pt-2.5 border-t border-border-light/60 flex flex-wrap gap-1.5">
            {selectedBrands.map((b) => (
              <FilterTag key={b} label={b} onRemove={() => toggleBrand(b)} />
            ))}
            {selectedPrice && <FilterTag label={selectedPrice} onRemove={() => setSelectedPrice(null)} />}
            {selectedYear && <FilterTag label={selectedYear} onRemove={() => setSelectedYear(null)} />}
            {selectedMileage && <FilterTag label={selectedMileage} onRemove={() => setSelectedMileage(null)} />}
            {selectedBodyTypes.map((bt) => (
              <FilterTag key={bt} label={bt} onRemove={() => toggleBodyType(bt)} />
            ))}
            {selectedCity && <FilterTag label={selectedCity} onRemove={() => setSelectedCity(null)} />}
          </div>
        )}
      </form>
    </div>
  );
}

/* ---- Small helper: removable filter tag ---- */
function FilterTag({ label, onRemove }: { label: string; onRemove: () => void }) {
  return (
    <span className="inline-flex items-center gap-1 h-7 px-2.5 text-[11px] font-medium bg-brand/5 text-brand rounded-lg">
      {label}
      <button
        type="button"
        onClick={onRemove}
        className="hover:bg-brand/10 rounded-full p-0.5 transition-colors"
      >
        <X className="size-3" />
      </button>
    </span>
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
/*  4. Trusted Dealerships                                             */
/* ================================================================== */
function TrustedDealerships() {
  const { navigateTo } = useNavigation();
  const { ref } = useHorizontalScroll();
  const businesses = useHomeBusinesses('agency');
  const move = (direction: number) => {
    if (!ref.current) return;
    const card = ref.current.firstElementChild as HTMLElement | null;
    const amount = (card?.offsetWidth ?? 300) + 16;
    ref.current.scrollBy({ left: direction * amount, behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' });
  };

  return (
    <Section id="home-dealerships">
      <div className={referenceStyles.dealers}>
        <div className={referenceStyles.dealerHeading}>
          <div>
            <span className={referenceStyles.dealerAccent} aria-hidden="true" />
            <h2>نمایندگی‌های آزاد گذر</h2>
            <p>نمایندگی‌های منتخب و معتبر برای خرید مطمئن خودرو</p>
          </div>
          <button type="button" onClick={() => navigateTo('dealerships')} className={referenceStyles.dealerViewAll}>
            مشاهده همه <ArrowLeft size={16} />
          </button>
        </div>
        <div className={referenceStyles.dealerSlider}>
          <div ref={ref} className={referenceStyles.dealerTrack}>
            {businesses.map((dealer) => (
              <button type="button" key={dealer.id}
                onClick={() => navigateTo('dealership-detail', { businessSlug: dealer.slug })}
                className={referenceStyles.dealerCard}>
                <div className={referenceStyles.dealerImage}>
                  {dealer.cover ? <OptimizedImage src={dealer.cover} alt="" width={576} height={352} loading="lazy" sizes="(min-width: 1024px) 25vw, (min-width: 640px) 50vw, 80vw" /> : <div className={referenceStyles.dealerPlaceholder}><Car size={48} strokeWidth={1} /></div>}
                  {dealer.verification_status === 'verified' && <span className={referenceStyles.dealerVerified}><ShieldCheck size={13} />تایید شده</span>}
                </div>
                <div className={referenceStyles.dealerDetails}>
                  <h3>{dealer.name}</h3>
                  <div className={referenceStyles.dealerMeta}>
                    <span><MapPin size={13} />{dealer.city}</span>
                    <span className={referenceStyles.dealerCount}><Car size={13} />{toPersianNumber(dealer.listing_count)} خودرو<ArrowLeft size={13} /></span>
                  </div>
                </div>
              </button>
            ))}
          </div>
          {businesses.length > 0 && <>
            <button type="button" onClick={() => move(-1)} aria-label="نمایندگی‌های بعدی" className={`${referenceStyles.dealerArrow} ${referenceStyles.dealerNext}`}><ChevronLeft size={18} /></button>
            <button type="button" onClick={() => move(1)} aria-label="نمایندگی‌های قبلی" className={`${referenceStyles.dealerArrow} ${referenceStyles.dealerPrevious}`}><ChevronRight size={18} /></button>
          </>}
        </div>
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
    { label: '۳ تا ۷ میلیارد', min: 3_000_000_000, max: 7_000_000_000, image: 'budget-3-to-7-billion' },
    { label: '۷ تا ۱۵ میلیارد', min: 7_000_000_000, max: 15_000_000_000, image: 'budget-7-to-15-billion' },
    { label: '۱۵ تا ۳۰ میلیارد', min: 15_000_000_000, max: 30_000_000_000, image: 'budget-15-to-30-billion' },
    { label: 'بالای ۳۰ میلیارد', min: 30_000_000_000, max: undefined, image: 'budget-above-30-billion-transparent' },
  ];
  return <Section className={premiumStyles.budgetSection} id="budget-categories">
    <div className={premiumStyles.budgetHeading}><h2>خودروهای لوکس بر اساس بودجه</h2><p>خودروهای لوکس بر اساس بودجه شما</p></div>
    <div className={premiumStyles.budgetGrid}>{budgetCategories.map((category) => <button key={category.image} className={referenceStyles.budgetCard} type="button" aria-label={`مشاهده خودروهای ${category.label}`} onClick={() => navigateTo('buy', { minPrice: category.min, maxPrice: category.max })}>
      <OptimizedImage src={`/images/home-reference/${category.image}.webp`} alt={category.label} width={1100} height={620} sizes="(max-width: 1023px) 50vw, 25vw" />
    </button>)}</div>
  </Section>;
}

function InstantSaleSection() {
  const { navigateTo } = useNavigation();
  const { listings, isLoading, error, reload } = useHomeListings('instant');
  return <Section className="bg-[#f8f7f3]" id="instant-listings-home">
    <div className="flex items-center justify-between gap-4 mb-7">
      <div className="flex items-center gap-3 flex-wrap"><h2 className="text-lg md:text-2xl font-bold text-brand flex items-center gap-2"><Zap className="size-5 text-[#a58a60]" />فروش فوری</h2><span className="text-xs md:text-sm text-text-muted">فرصتی محدود</span></div>
      <button onClick={() => navigateTo('instant-sale')} className="shrink-0 text-xs md:text-sm text-[#9c8055] flex items-center gap-2">مشاهده همه<ArrowLeft className="size-4" /></button>
    </div>
    <ListingRail listings={listings} loading={isLoading} error={error} onRetry={reload} kind="instant" />
  </Section>;
}

/* ================================================================== */
/*  7. Trusted Galleries                                                */
/* ================================================================== */
function TrustedGalleries() {
  const { navigateTo } = useNavigation();
  const { ref } = useHorizontalScroll();
  const businesses = useHomeBusinesses('gallery');

  return (
    <Section>
      <div className="flex items-center justify-between mb-8">
        <SectionTitle>نمایشگاه‌های معتمد آزاد گذر</SectionTitle>
        <button
          onClick={() => navigateTo('galleries')}
          className="text-sm text-gold-dark hover:text-gold font-medium flex items-center gap-1 transition-colors"
        >
          مشاهده همه
          <ArrowLeft className="size-4" />
        </button>
      </div>
      <div className="relative">
        <div ref={ref} className="flex gap-4 overflow-x-auto scrollbar-hide pb-2">
          {businesses.map((gallery) => (
            <button
              key={gallery.id}
              onClick={() => navigateTo('gallery-detail', { businessSlug: gallery.slug })}
              className="flex-shrink-0 w-64 md:w-72 rounded-xl overflow-hidden bg-white border border-border-light hover-lift group"
            >
              <div className="relative h-40 overflow-hidden">
                {gallery.cover ? <OptimizedImage src={gallery.cover} alt="" width={576} height={320} className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500" /> : <div className="size-full bg-gradient-to-br from-brand to-brand-light" />}
                <div className="absolute inset-0 bg-gradient-to-t from-black/60 to-transparent" />
                <div className="absolute top-2.5 left-2.5 bg-gold text-brand text-[10px] px-2 py-0.5 rounded-md flex items-center gap-1 font-medium"><ShieldCheck className="size-3" />تایید شده</div>
              </div>
              <div className="p-3.5">
                <p className="text-sm font-bold text-text-primary mb-1.5">{gallery.name}</p>
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-1.5 text-xs text-text-muted">
                    <MapPin className="size-3" />
                    <span>{gallery.city}</span>
                  </div>
                  <div className="flex items-center gap-1 text-xs text-gold-dark">
                    <Car className="size-3 text-gold" />
                    <span className="font-medium">{toPersianNumber(gallery.listing_count)} خودرو</span>
                  </div>
                </div>
              </div>
            </button>
          ))}
        </div>
      </div>
    </Section>
  );
}

/* ================================================================== */
/*  8. Special Offers                                                   */
/* ================================================================== */
function SpecialOffersSection() {
  const { navigateTo } = useNavigation();
  const { ref, scroll } = useHorizontalScroll();
  const { listings, isLoading } = useHomeListings('special');

  return (
    <Section className="bg-warm-gray">
      <div className="flex items-center justify-between mb-8">
        <div>
          <h2 className="text-xl md:text-2xl font-bold text-text-primary flex items-center gap-2">
            <Award className="size-5 text-gold" />
            فروش ویژه
            <span className="text-sm font-normal text-text-muted mr-2">| فرصت‌های طلایی مالکیت</span>
          </h2>
        </div>
        <button
          onClick={() => navigateTo('special-sale')}
          className="text-sm text-gold-dark hover:text-gold font-medium flex items-center gap-1 transition-colors"
        >
          مشاهده همه
          <ArrowLeft className="size-4" />
        </button>
      </div>
      <div className="relative">
        <div ref={ref} className="flex gap-4 overflow-x-auto scrollbar-hide pb-2">
          {isLoading && <div className="w-full py-10 flex items-center justify-center"><Loader2 className="size-7 animate-spin text-gold-dark" /></div>}
          {!isLoading && listings.length === 0 && <p className="w-full py-10 text-center text-sm text-text-muted">فعلاً آگهی ویژه فعالی وجود ندارد.</p>}
          {listings.map((listing) => (
            <div key={listing.id} className="flex-shrink-0 w-72">
              <PublicListingCard listing={listing} emphasis="special" compact />
            </div>
          ))}
        </div>
        <button
          onClick={() => scroll('right')}
          className="absolute -left-3 top-1/2 -translate-y-1/2 w-8 h-8 bg-white rounded-full shadow-premium flex items-center justify-center hover:shadow-premium-lg transition-shadow z-10"
        >
          <ChevronRight className="size-4 text-text-secondary" />
        </button>
        <button
          onClick={() => scroll('left')}
          className="absolute -right-3 top-1/2 -translate-y-1/2 w-8 h-8 bg-white rounded-full shadow-premium flex items-center justify-center hover:shadow-premium-lg transition-shadow z-10"
        >
          <ChevronLeft className="size-4 text-text-secondary" />
        </button>
      </div>
    </Section>
  );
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
  return <Section className="bg-[#f8f7f3]" id="latest-listings-home">
    <div className="flex items-center justify-between gap-4 mb-7">
      <div className="flex items-center gap-3 flex-wrap"><h2 className="text-lg md:text-2xl font-bold text-brand flex items-center gap-2">تازه‌ترین خودروهای ثبت‌شده</h2></div>
      <button onClick={() => navigateTo('buy')} className="shrink-0 text-xs md:text-sm text-[#9c8055] flex items-center gap-2">مشاهده همه<ArrowLeft className="size-4" /></button>
    </div>
    <ListingRail listings={listings} loading={isLoading} error={error} onRetry={reload} kind="latest" />
  </Section>;
}

/* ================================================================== */
/*  11. Educational Videos                                              */
/* ================================================================== */
function EducationalVideos() {
  const { navigateTo } = useNavigation();
  const { ref } = useHorizontalScroll();
  const { data, loading, error, reload } = useContentPage<EducationalVideoSummary>('videos', { pageSize: 6 });

  return (
    <Section id="home-videos">
      <div className={referenceStyles.videoHeading}>
        <h2>ویدیوهای آموزشی</h2>
        <button
          type="button"
          onClick={() => navigateTo('videos')}
          className={referenceStyles.dealerViewAll}
        >
          مشاهده همه
          <ArrowLeft className="size-4" />
        </button>
      </div>
      <div className="relative">
        <div ref={ref} className={referenceStyles.videoTrack}>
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
                  alt={video.title}
                  width={576}
                  height={320}
                  loading="lazy"
                  sizes="(min-width: 1024px) 25vw, 50vw"
                  className="w-full h-full object-cover"
                />}
                <div className={referenceStyles.videoPlay}>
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
    </Section>
  );
}

/* ================================================================== */
/*  12. FAQ Section                                                     */
/* ================================================================== */
function FAQSection() {
  const { navigateTo } = useNavigation();
  const { data, loading, error, reload } = useContentPage<FrequentlyAskedQuestion>('faqs', { pageSize: 6 });

  return (
    <Section className="bg-warm-gray">
      <div className="max-w-3xl mx-auto">
        <div className="flex items-start justify-between gap-3">
          <SectionTitle subtitle="پاسخ سوالات رایج درباره خدمات آزاد گذر">سوالات متداول</SectionTitle>
          <button type="button" onClick={() => navigateTo('faq')} className="text-sm text-gold-dark">مشاهده همه</button>
        </div>
        {loading && <p role="status" className="py-4 text-sm">در حال دریافت سؤال‌ها...</p>}
        {error && <button type="button" onClick={reload} className="py-4 text-sm text-destructive">دریافت سؤال‌ها ناموفق بود؛ تلاش دوباره</button>}
        {!loading && !error && !data?.results.length && <p className="py-4 text-sm text-text-muted">سؤالی منتشر نشده است.</p>}
        <Accordion type="single" collapsible className="space-y-2">
          {data?.results.map((faq) => (
            <AccordionItem
              key={faq.id}
              value={String(faq.id)}
              className="bg-white rounded-xl border border-border-light px-5 data-[state=open]:shadow-card"
            >
              <AccordionTrigger className="text-sm font-semibold text-text-primary hover:no-underline py-4 text-right">
                {faq.question}
              </AccordionTrigger>
              <AccordionContent className="text-sm text-text-muted leading-7 pb-4">
                {faq.answer}
              </AccordionContent>
            </AccordionItem>
          ))}
        </Accordion>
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
      <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
        {data?.results.map((article) => (
          <button
            key={article.id}
            onClick={() => navigateTo('article-detail', { articleSlug: article.slug })}
            className="text-right bg-white rounded-xl border border-border-light overflow-hidden hover-lift group"
          >
            <div className="relative h-48 overflow-hidden">
              {article.cover_image_url && <OptimizedImage
                src={contentImageUrl(article.cover_image_url)}
                alt={article.title}
                width={800}
                height={480}
                className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
              />}
              <div className="absolute top-2.5 right-2.5">
                <Badge className="bg-white/90 text-text-primary text-[10px] px-2.5 py-0.5 rounded-md font-medium border-0">
                  {article.category_label}
                </Badge>
              </div>
            </div>
            <div className="p-4">
              <h3 className="text-sm font-semibold text-text-primary line-clamp-2 leading-6 mb-2">
                {article.title}
              </h3>
              <p className="text-xs text-text-muted line-clamp-2 leading-5 mb-3">
                {article.summary}
              </p>
              <div className="flex items-center justify-between text-[11px] text-text-muted">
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
