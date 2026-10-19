'use client';

import { useEffect, useState } from 'react';
import useEmblaCarousel from 'embla-carousel-react';
import { ArrowLeft, ChevronLeft, ChevronRight, FileText, History, Settings2, Wrench, Sparkles, PlusCircle } from 'lucide-react';
import { PublicListingCard } from '@/components/vehicle/PublicListingCard';
import { OptimizedImage } from '@/components/ui/optimized-image';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { useNavigation } from '@/stores/navigation';
import { useAuth } from '@/stores/auth';
import type { PublicListingSummary } from '@/lib/listing-api';
import styles from './premium-home.module.css';
import { useCatalogOptions } from '@/hooks/use-catalog-options';
import { bodyTypeImages } from '@/lib/mock-data';

const referenceBodyImages: Record<string, string> = {
  'سدان': 'body-sedan-v2', 'هاچ‌بک': 'body-hatchback-v2', 'شاسی‌بلند': 'body-suv-v2',
  'کراس‌اوور': 'body-crossover-v2', 'کوپه': 'body-coupe-v2', 'کابریولت': 'body-cabriolet-v2', 'کابریو': 'body-cabriolet-v2', 'کابریوله': 'body-cabriolet-v2', 'کروک': 'body-cabriolet-v2',
};

export function BodyTypeRail() {
  const navigateTo = useNavigation(s => s.navigateTo);
  const { bodyTypes, loading, error, reload } = useCatalogOptions();
  const matchingTypes = bodyTypes.filter((type) => referenceBodyImages[type]);
  const shownTypes = matchingTypes.length ? matchingTypes : bodyTypes;
  const [viewport, api] = useEmblaCarousel({ direction: 'rtl', align: 'start', breakpoints: { '(max-width: 1023px)': { active: false } } });
  const [edges, setEdges] = useState({ prev: false, next: false });
  useEffect(() => {
    if (!api) return;
    const update = () => setEdges({ prev: api.canScrollPrev(), next: api.canScrollNext() });
    update();
    api.on('select', update).on('reInit', update);
    return () => { api.off('select', update).off('reInit', update); };
  }, [api]);
  const scroll = (direction: 'prev' | 'next') => {
    const instant = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (direction === 'prev') api?.scrollPrev(instant);
    else api?.scrollNext(instant);
  };
  return <section className={styles.bodySection} dir="rtl" aria-labelledby="body-types-title">
    <div className="container mx-auto px-6">
      <div className={styles.bodyHeader}>
        <h2 id="body-types-title">نوع بدنه خودرو</h2>
        <button onClick={() => navigateTo('buy')}>مشاهده همه <ArrowLeft size={16} /></button>
      </div>
      <div className={styles.bodyRail} role="region" aria-label="دسته‌بندی نوع بدنه" aria-roledescription="اسلایدر">
        <div ref={viewport} className={styles.viewport}>
          <div className={styles.bodyTrack}>
            {loading && <p role="status" className={styles.empty}>در حال دریافت انواع بدنه…</p>}
            {error && <button onClick={reload} className={styles.empty}>دریافت انواع بدنه ناموفق بود؛ تلاش دوباره</button>}
            {!loading && !error && bodyTypes.length === 0 && <p className={styles.empty}>دسته‌بندی خودرو هنوز ثبت نشده است.</p>}
            {shownTypes.map(type => <button key={type} className={styles.bodyCard} onClick={() => navigateTo('buy', { bodyType: type })}>
              <div className={styles.bodyImage}>{referenceBodyImages[type] || bodyTypeImages[type] ? <OptimizedImage src={referenceBodyImages[type] ? `/images/home-reference/${referenceBodyImages[type]}.webp` : bodyTypeImages[type]} alt="" width={600} height={400} sizes="(max-width: 1023px) 33vw, 20vw" /> : <Settings2 size={56} aria-hidden="true" />}</div>
              <span className={styles.bodyPlatform}>{type}</span>
            </button>)}
          </div>
        </div>
        {!loading && !error && bodyTypes.length > 0 && <>
          <button className={`${styles.arrow} ${styles.prev}`} aria-label="انواع بدنه قبلی" disabled={!edges.prev} onClick={() => scroll('prev')}><ChevronRight size={18} /></button>
          <button className={`${styles.arrow} ${styles.next}`} aria-label="انواع بدنه بعدی" disabled={!edges.next} onClick={() => scroll('next')}><ChevronLeft size={18} /></button>
        </>}
      </div>
    </div>
  </section>;
}

export function ListingRail({ listings, loading, kind, error = false, onRetry }: { listings: PublicListingSummary[]; loading: boolean; kind: 'instant' | 'latest'; error?: boolean; onRetry?: () => void }) {
  const [reduced, setReduced] = useState(false);
  const [viewport, api] = useEmblaCarousel({ direction: 'rtl', align: 'start', slidesToScroll: 1, duration: reduced ? 0 : 25 });
  const [edges, setEdges] = useState({ prev: false, next: false });
  useEffect(() => {
    const media = window.matchMedia('(prefers-reduced-motion: reduce)');
    const update = () => setReduced(media.matches);
    update(); media.addEventListener('change', update);
    return () => media.removeEventListener('change', update);
  }, []);
  useEffect(() => {
    if (!api) return;
    const update = () => setEdges({ prev: api.canScrollPrev(), next: api.canScrollNext() });
    update(); api.on('select', update).on('reInit', update);
    return () => { api.off('select', update).off('reInit', update); };
  }, [api]);
  return <div className={styles.rail} role="region" aria-roledescription="اسلایدر" aria-label={kind === 'instant' ? 'خودروهای فروش فوری' : 'تازه‌ترین خودروها'}>
    <div ref={viewport} className={styles.viewport}>
      <div className={styles.track}>
        {loading ? <p className={styles.empty} role="status">در حال دریافت خودروها…</p> : error ? <button className={styles.empty} onClick={onRetry}>دریافت خودروها انجام نشد؛ تلاش دوباره</button> : !listings.length ? <p className={styles.empty}>هنوز آگهی فعالی در این بخش ثبت نشده است.</p> : listings.map(listing => <div className={styles.slide} key={listing.id}><PublicListingCard listing={listing} emphasis={kind === 'instant' ? 'instant' : 'default'} homeVariant={kind} compact /></div>)}
      </div>
    </div>
    {listings.length > 0 && <><button className={`${styles.arrow} ${styles.prev}`} aria-label="خودروهای قبلی" disabled={!edges.prev} onClick={() => api?.scrollPrev()}><ChevronRight size={18} /></button><button className={`${styles.arrow} ${styles.next}`} aria-label="خودروهای بعدی" disabled={!edges.next} onClick={() => api?.scrollNext()}><ChevronLeft size={18} /></button></>}
  </div>;
}

export function AuctionSection() {
  const navigateTo = useNavigation(s => s.navigateTo);
  return <section className={styles.auctionSection} dir="rtl" aria-labelledby="auction-title"><div className={styles.auction}>
    <div className={styles.auctionCopy}><span className={styles.eyebrow}>به‌زودی</span><h2 id="auction-title">مزایده آنلاین خودرو</h2><p>روشی تازه برای خرید خودرو؛ مزایده آنلاین آزادگذر در حال آماده‌سازی است. تا آن زمان، خودروهای موجود را بررسی کنید.</p><div className={styles.actions}><Button onClick={() => navigateTo('buy')}>مشاهده خودروهای موجود <ArrowLeft size={16} /></Button><Button variant="outline" onClick={() => navigateTo('faq')}>راهنمای خرید</Button></div></div>
    <OptimizedImage src="/images/home-reference/auction-section-visual-v1.webp" alt="خودروی لوکس؛ تصویر معرفی مزایده" width={900} height={480} className={styles.auctionImage} />
    <dl className={styles.stats}>{['قیمت پایه', 'بالاترین پیشنهاد', 'زمان پایان مزایده'].map(label => <div key={label}><dt>{label}</dt><dd aria-label="مزایده فعالی وجود ندارد">—</dd></div>)}</dl>
  </div></section>;
}

export function SmartIdentitySection() {
  const navigateTo = useNavigation(s => s.navigateTo);
  const isAuthenticated = useAuth(s => s.isAuthenticated);
  const [intent, setIntent] = useState<string | null>(null);
  return <section className={styles.identity} dir="rtl" aria-labelledby="identity-title"><div className={styles.identityInner}>
    <div className={styles.identityCopy}><span className={styles.eyebrow}><Sparkles size={16} /> پرونده دیجیتال خودروی شما</span><h2 id="identity-title">شناسنامه هوشمند <span>آزادگذر</span></h2><p>تمام اطلاعات خودروی شما، در یک هویت دیجیتال ماندگار؛ همیشه همراه، همیشه در دسترس.</p><div className={styles.actions}><Button onClick={() => setIntent('ثبت خودرو در شناسنامه')}><PlusCircle size={18} />ثبت خودرو در شناسنامه</Button><Button variant="outline" onClick={() => setIntent('مشاهده شناسنامه من')}>مشاهده شناسنامه من</Button></div><small>پرونده شخصی برای اطلاعات ثبت‌شده توسط شما · به‌زودی</small></div>
    <div className={styles.identityArt}><OptimizedImage src="/images/smart-id-home.webp" alt="خودروی لوکس با خطوط دیجیتال طلایی" width={1200} height={800} sizes="(max-width: 900px) 100vw, 50vw" />{[{ label: 'مشخصات فنی', Icon: Settings2 }, { label: 'سوابق و خدمات', Icon: Wrench }, { label: 'مدارک خودرو', Icon: FileText }, { label: 'تاریخچه اطلاعات', Icon: History }].map(({ label, Icon }, i) => <div key={label} className={`${styles.glass} ${styles[`glass${i}`]}`}><Icon size={19} /><span>{label}</span></div>)}</div>
  </div><Dialog open={!!intent} onOpenChange={open => { if (!open) setIntent(null); }}><DialogContent><DialogHeader><DialogTitle>{intent}</DialogTitle><DialogDescription>ثبت و نگهداری پرونده شخصی خودرو هنوز در دسترس نیست. پس از فعال شدن این خدمت، می‌توانید اطلاعات خودروی خود را در حساب کاربری ثبت و مشاهده کنید.</DialogDescription></DialogHeader>{!isAuthenticated && <Button onClick={() => navigateTo('login')}>ورود به حساب کاربری</Button>}<Button variant="outline" onClick={() => setIntent(null)}>متوجه شدم</Button></DialogContent></Dialog></section>;
}
