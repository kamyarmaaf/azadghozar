'use client';

import { useEffect, useState } from 'react';
import useEmblaCarousel from 'embla-carousel-react';
import { ArrowLeft, ChevronLeft, ChevronRight, Clock3, Gavel, Settings2 } from 'lucide-react';
import { PublicListingCard } from '@/components/vehicle/PublicListingCard';
import { OptimizedImage } from '@/components/ui/optimized-image';
import { Button } from '@/components/ui/button';
import { useNavigation } from '@/stores/navigation';
import type { PublicListingSummary } from '@/lib/listing-api';
import styles from './premium-home.module.css';
import { useCatalogOptions } from '@/hooks/use-catalog-options';
import { bodyTypeImages } from '@/lib/body-type-images';
import { auctionMoney, listAuctions, type AuctionSummary } from '@/lib/auction-api';
import { resolveMediaUrl } from '@/lib/api';
import { toPersianNumber } from '@/lib/utils';

const referenceBodyStyles = [
  { asset: 'coupe', labels: ['کوپه'], color: '#B9C8D6' },
  { asset: 'crossover', labels: ['کراس‌اوور', 'کراس‌اور'], color: '#C5C3BF' },
  { asset: 'suv', labels: ['شاسی‌بلند'], color: '#D7D3CA' },
  { asset: 'sedan', labels: ['سدان'], color: '#CCD1D4' },
  { asset: 'hatchback', labels: ['هاچ‌بک'], color: '#B8BDC1' },
  { asset: 'cabriolet', labels: ['کابریوله', 'کابریولت', 'کابریو', 'کروک'], color: '#D9C7A9' },
];

export function BodyTypeRail() {
  const navigateTo = useNavigation(s => s.navigateTo);
  const { bodyTypes, loading, error, reload } = useCatalogOptions();
  const featured = referenceBodyStyles.flatMap(({ asset, labels, color }) =>
    labels.filter(label => bodyTypes.includes(label)).map(label => ({
      label, color, src: `/images/home-reference/reference-body-${asset}.webp`,
    })),
  );
  const shownTypes = featured.length ? featured : bodyTypes.map(label => ({
    label, color: '#D7D3CA', src: bodyTypeImages[label],
  }));
  const [activeType, setActiveType] = useState<string | null>(null);
  const activeColor = shownTypes.find(type => type.label === activeType)?.color ?? shownTypes[0]?.color;
  const [viewport, api] = useEmblaCarousel({ direction: 'rtl', align: 'start', duration: 36 });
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
  return <section className={styles.bodySection} data-home-full-width dir="rtl" aria-labelledby="body-types-title" style={{ '--body-tint': activeColor } as React.CSSProperties}>
    <div className={styles.referenceContainer}>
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
            {shownTypes.map(({ label, src }) => <button key={label} type="button" className={styles.bodyCard}
              onMouseEnter={() => setActiveType(label)} onFocus={() => setActiveType(label)}
              onClick={() => navigateTo('buy', { bodyType: label })}>
              <span className={styles.bodyPlatform} aria-hidden="true" />
              <span className={styles.bodyLabel}>{label}</span>
              <span className={styles.bodyImage}>{src ? <OptimizedImage src={src} alt="" width={640} height={427} sizes="(max-width: 639px) 50vw, (max-width: 1023px) 33vw, 25vw" draggable={false} /> : <Settings2 size={56} aria-hidden="true" />}</span>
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
  return <div className={styles.rail} dir="rtl" role="region" aria-roledescription="اسلایدر" aria-label={kind === 'instant' ? 'خودروهای فروش فوری' : 'تازه‌ترین خودروها'}>
    <div ref={viewport} className={styles.viewport}>
      <div className={styles.track}>
        {loading ? <p className={styles.empty} role="status">در حال دریافت خودروها…</p> : error ? <button className={styles.empty} onClick={onRetry}>دریافت خودروها انجام نشد؛ تلاش دوباره</button> : !listings.length ? <p className={styles.empty}>هنوز آگهی فعالی در این بخش ثبت نشده است.</p> : listings.map(listing => <div className={styles.slide} key={listing.id}><PublicListingCard listing={listing} homeVariant={kind} /></div>)}
      </div>
    </div>
    {listings.length > 0 && <><button className={`${styles.arrow} ${styles.prev}`} aria-label="خودروهای قبلی" disabled={!edges.prev} onClick={() => api?.scrollPrev()}><ChevronRight size={18} /></button><button className={`${styles.arrow} ${styles.next}`} aria-label="خودروهای بعدی" disabled={!edges.next} onClick={() => api?.scrollNext()}><ChevronLeft size={18} /></button></>}
  </div>;
}

function AuctionCountdown({ endsAt }: { endsAt: string }) {
  const end = Date.parse(endsAt);
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = window.setInterval(() => {
      const current = Date.now();
      setNow(current);
      if (current >= end) window.clearInterval(timer);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [end]);
  const seconds = Math.max(0, Math.ceil((end - now) / 1000));
  const fields = [
    ['روز', Math.floor(seconds / 86400)],
    ['ساعت', Math.floor(seconds / 3600) % 24],
    ['دقیقه', Math.floor(seconds / 60) % 60],
    ['ثانیه', seconds % 60],
  ] as const;
  return <div className={styles.auctionClock} role="timer" aria-label="زمان باقی‌مانده مزایده">
    <p><Clock3 size={17} /> زمان باقی‌مانده مزایده</p>
    <dl>{fields.map(([label, value]) => <div key={label}>
      <dt>{label}</dt><dd>{toPersianNumber(String(value).padStart(2, '0'))}</dd>
    </div>)}</dl>
  </div>;
}

export function AuctionSection() {
  const navigateTo = useNavigation(s => s.navigateTo);
  const [auctions, setAuctions] = useState<AuctionSummary[]>([]);
  const [index, setIndex] = useState(0);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [revision, setRevision] = useState(0);
  const auction = auctions[index];

  useEffect(() => {
    const controller = new AbortController();
    listAuctions(new URLSearchParams({ status: 'active', sort: 'ending' }), controller.signal)
      .then(({ results }) => {
        if (controller.signal.aborted) return;
        setAuctions(results);
        setIndex(0);
        setStatus('ready');
      })
      .catch(() => {
        if (!controller.signal.aborted) setStatus('error');
      });
    return () => controller.abort();
  }, [revision]);

  useEffect(() => {
    if (!auction) return;
    const untilEnd = Date.parse(auction.ends_at) - Date.now();
    // A device clock that is ahead of the server should not trigger repeat requests.
    if (untilEnd <= 0 || untilEnd > 2_147_482_647) return;
    const refresh = window.setTimeout(() => {
      setAuctions([]);
      setStatus('loading');
      setRevision(value => value + 1);
    }, untilEnd + 1000);
    return () => window.clearTimeout(refresh);
  }, [auction]);

  function select(offset: number) {
    setIndex(value => (value + offset + auctions.length) % auctions.length);
  }

  return <section className={styles.auctionSection} data-home-full-width dir="rtl" aria-labelledby="auction-title">
    <div className={styles.referenceContainer}><div className={styles.auction}>
      <div className={styles.auctionVisual}>
        <div className={styles.auctionStage}>
          {auction?.cover ? <OptimizedImage src={resolveMediaUrl(auction.cover)} alt={auction.title} fill
            sizes="(max-width: 767px) 100vw, (max-width: 1280px) 60vw, 760px" className={styles.auctionImage} /> :
            <div className={styles.auctionPlaceholder}><Gavel size={42} aria-hidden="true" /><span>
              {auction ? 'تصویری برای این خودرو ثبت نشده است' : status === 'loading' ? 'در حال دریافت مزایده‌ها…' : status === 'error' ? 'دریافت مزایده‌ها ناموفق بود' : 'در حال حاضر مزایدهٔ فعالی وجود ندارد'}
            </span></div>}
          {auctions.length > 1 && <>
            <button type="button" className={`${styles.arrow} ${styles.prev}`} aria-label="مزایدهٔ قبلی" onClick={() => select(-1)}><ChevronRight size={18} /></button>
            <button type="button" className={`${styles.arrow} ${styles.next}`} aria-label="مزایدهٔ بعدی" onClick={() => select(1)}><ChevronLeft size={18} /></button>
          </>}
        </div>
        {auction && <AuctionCountdown key={auction.ends_at} endsAt={auction.ends_at} />}
      </div>
      <div className={styles.auctionCopy}>
        <span className={styles.eyebrow}><Gavel size={15} />{auction ? 'مزایده فعال' : 'مزایده آنلاین'}</span>
        <h2 id="auction-title">مزایده آنلاین خودرو</h2>
        {auction ? <div aria-live="polite">
          <h3>{auction.title}</h3>
          <p>مدل {toPersianNumber(auction.year)}{auction.city && ` · ${auction.city}`}</p>
          <dl className={styles.stats}>
            <div><dt>قیمت پایه</dt><dd>{auctionMoney(auction.start_price)}</dd></div>
            <div><dt>بالاترین پیشنهاد</dt><dd>{auction.highest_bid ? auctionMoney(auction.highest_bid) : 'هنوز پیشنهادی ثبت نشده'}</dd></div>
            <div><dt>بیعانه</dt><dd>{auctionMoney(auction.deposit_amount)}</dd></div>
          </dl>
        </div> : <p>مزایده‌های خودرو را ببینید و در زمان برگزاری پیشنهاد خود را ثبت کنید.</p>}
        <div className={styles.actions}>
          {auction && <Button onClick={() => navigateTo('auction-detail', { auctionId: String(auction.id) })}>مشاهده و ثبت پیشنهاد <ArrowLeft size={16} /></Button>}
          <Button variant={auction ? 'outline' : 'default'} onClick={() => navigateTo('auction')}>مشاهده همه مزایده‌ها <ArrowLeft size={16} /></Button>
          {status === 'error' && <Button variant="outline" onClick={() => { setStatus('loading'); setRevision(value => value + 1); }}>تلاش دوباره</Button>}
        </div>
      </div>
    </div></div>
  </section>;
}
