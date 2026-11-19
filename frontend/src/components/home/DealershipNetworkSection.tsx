'use client';

import { OptimizedImage } from '@/components/ui/optimized-image';
import { ArrowLeft, Clock3, MapPin, Phone, Store } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { useNavigation } from '@/stores/navigation';
import { buildPageUrl, type PageId } from '@/lib/routes';
import { fetchBusinesses, type BusinessProfile } from '@/lib/business-api';
import { DealershipInteractiveMap, type MappedDealer, type NorthProvince } from './DealershipInteractiveMap';
import styles from './DealershipNetworkSection.module.css';

// City-centre points on the existing province SVG, never street-address coordinates.
const CITIES: { city: string; province: NorthProvince; x: number; y: number }[] = [
  { city: 'رشت', province: 'گیلان', x: 26.43, y: 17.03 },
  { city: 'بندر انزلی', province: 'گیلان', x: 24.46, y: 15.82 },
  { city: 'لاهیجان', province: 'گیلان', x: 28.93, y: 17.27 },
  { city: 'ساری', province: 'مازندران', x: 46.28, y: 21.82 },
  { city: 'بابل', province: 'مازندران', x: 43.39, y: 22.64 },
  { city: 'آمل', province: 'مازندران', x: 40.66, y: 22.64 },
  { city: 'چالوس', province: 'مازندران', x: 35.54, y: 21.82 },
];

const subscribeMotion = (callback: () => void) => {
  const media = window.matchMedia('(prefers-reduced-motion: reduce)');
  media.addEventListener('change', callback);
  return () => media.removeEventListener('change', callback);
};
const motionSnapshot = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

function DealershipCardImage({ dealer }: { dealer: BusinessProfile }) {
  const [failed, setFailed] = useState(false);
  const src = dealer.cover || dealer.logo;

  return (
    <span className={styles.imageWrap}>
      {src && !failed ? <OptimizedImage src={src} alt="" fill loading="lazy" sizes="120px"
        className={dealer.cover ? styles.image : styles.logo} onError={() => setFailed(true)} />
        : <Store size={32} strokeWidth={1.3} aria-hidden="true" />}
    </span>
  );
}

const cityKey = (value: string) => value.normalize('NFKC').replace(/ي/g, 'ی').replace(/ك/g, 'ک').replace(/[\s\u200c]+/g, '');

function DealershipLink({ page, slug, ...props }: Omit<React.ComponentPropsWithoutRef<'a'>, 'href' | 'onClick'> & { page: PageId; slug?: string }) {
  const navigateTo = useNavigation((state) => state.navigateTo);
  const data = slug ? { businessSlug: slug } : undefined;
  return <a {...props} href={buildPageUrl(page, data)} onClick={(event) => {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    navigateTo(page, data);
  }} />;
}

export function DealershipNetworkSection() {
  const reducedMotion = useSyncExternalStore(subscribeMotion, motionSnapshot, () => false);
  const viewportRef = useRef<HTMLDivElement>(null);
  const groupRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<{ startY: number; scrollTop: number; dragged: boolean } | null>(null);
  const suppressClickRef = useRef(false);
  const pausedRef = useRef(false);
  const wheelTimerRef = useRef<number | null>(null);
  const [dealers, setDealers] = useState<BusinessProfile[]>([]);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [retry, setRetry] = useState(0);
  const [inView, setInView] = useState(false);
  const [autoPlay, setAutoPlay] = useState(true);

  useEffect(() => {
    const controller = new AbortController();
    void fetchBusinesses({ kind: 'agency', pageSize: 8, signal: controller.signal })
      .then(({ results }) => {
        if (controller.signal.aborted) return;
        setDealers(results);
        setStatus('ready');
      })
      .catch(() => { if (!controller.signal.aborted) setStatus('error'); });
    return () => controller.abort();
  }, [retry]);

  useEffect(() => {
    const viewport = viewportRef.current;
    if (!viewport || !('IntersectionObserver' in window)) return;
    const observer = new IntersectionObserver(([entry]) => setInView(entry.isIntersecting));
    observer.observe(viewport);
    return () => observer.disconnect();
  }, []);

  const mappedDealers = useMemo<MappedDealer[]>(() => CITIES.flatMap(({ city, province, x, y }) => {
    const local = dealers.filter((dealer) => cityKey(dealer.city) === cityKey(city)
      && (!dealer.province.trim() || cityKey(dealer.province.replace(/^استان\s+/, '')) === cityKey(province)));
    return local.length ? [{ id: String(local[0].id), city, province, x, y, dealerIds: local.map((dealer) => String(dealer.id)) }] : [];
  }), [dealers]);
  const [province, setProvince] = useState<NorthProvince | null>(null);
  const visible = useMemo(() => province ? dealers.filter((dealer) => cityKey(dealer.province.replace(/^استان\s+/, '')) === cityKey(province) || (!dealer.province.trim() && mappedDealers.some((marker) => marker.province === province && marker.dealerIds.includes(String(dealer.id))))) : dealers, [dealers, mappedDealers, province]);
  const [selected, setSelectedId] = useState<string | null>(null);
  const selectedId = visible.some((dealer) => String(dealer.id) === selected) ? selected : (visible[0] ? String(visible[0].id) : null);
  const [focusId, setFocusId] = useState<string | null>(null);
  const [focusRequest, setFocusRequest] = useState(0);
  const [pauseHover, setPauseHover] = useState(false);
  const [pauseFocus, setPauseFocus] = useState(false);
  const [pausePointer, setPausePointer] = useState(false);
  const paused = pauseHover || pauseFocus || pausePointer;
  const loop = !reducedMotion && autoPlay && visible.length > 2;

  useEffect(() => {
    const viewport = viewportRef.current;
    if (viewport) viewport.scrollTop = 0;
  }, [visible, loop]);

  useEffect(() => { pausedRef.current = paused; }, [paused]);

  useEffect(() => () => {
    if (wheelTimerRef.current) window.clearTimeout(wheelTimerRef.current);
  }, []);

  useEffect(() => {
    if (!loop || !inView) return;
    const viewport = viewportRef.current;
    if (!viewport) return;
    let frame = 0;
    let previous = performance.now();
    let remainder = 0;
    const animate = (now: number) => {
      const elapsed = Math.min(now - previous, 64);
      previous = now;
      if (!pausedRef.current) {
        remainder += elapsed * .014;
        const pixels = Math.floor(remainder);
        if (pixels) {
          viewport.scrollTop += pixels;
          remainder -= pixels;
        }
      }
      frame = requestAnimationFrame(animate);
    };
    frame = requestAnimationFrame(animate);
    return () => cancelAnimationFrame(frame);
  }, [inView, loop, visible]);

  const focusDealer = (id: string) => {
    setSelectedId(id);
    setFocusId(id);
    setFocusRequest((value) => value + 1);
  };
  const select = (id: string) => {
    const index = visible.findIndex((dealer) => String(dealer.id) === id);
    if (index < 0) return;
    const target = groupRef.current?.children.item(index) as HTMLElement | null;
    const viewport = viewportRef.current;
    if (target && viewport) {
      viewport.scrollTo({ top: Math.max(0, target.offsetTop - (viewport.clientHeight - target.offsetHeight) / 2), behavior: reducedMotion ? 'auto' : 'smooth' });
    }
    setPausePointer(true);
    if (wheelTimerRef.current) window.clearTimeout(wheelTimerRef.current);
    wheelTimerRef.current = window.setTimeout(() => setPausePointer(false), 900);
    focusDealer(id);
  };
  const chooseProvince = (next: NorthProvince | null) => {
    setProvince(next);
    setFocusId(null);
    setSelectedId(null);
  };
  const finishPointer = (event: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag) return;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
    dragRef.current = null;
    setPausePointer(false);
    if (drag.dragged) {
      suppressClickRef.current = true;
      window.setTimeout(() => { suppressClickRef.current = false; }, 0);
    }
  };

  const renderCards = (copy: 'original' | 'duplicate') => visible.map((dealer) => (
    <article key={`${copy}-${dealer.id}`} className={`${styles.card} ${String(dealer.id) === selectedId ? styles.cardActive : ''}`} aria-hidden={copy === 'duplicate' ? 'true' : undefined}>
      <button type="button" className={styles.cardSelect} onClick={() => { if (!suppressClickRef.current) focusDealer(String(dealer.id)); }} aria-label={`انتخاب ${dealer.name} در ${dealer.city}`} tabIndex={copy === 'duplicate' ? -1 : 0}>
        <DealershipCardImage key={dealer.cover || dealer.logo || 'placeholder'} dealer={dealer} />
        <span className={styles.cardText}>
          <strong title={dealer.name}>{dealer.name}</strong>
          <span className={styles.locationLine}><MapPin size={13} />{[dealer.city, dealer.province].filter(Boolean).join('، ') || 'موقعیت ثبت نشده'}</span>
          {dealer.address && <small className={styles.addressLine} title={dealer.address}>{dealer.address}</small>}
          {dealer.phone && <span className={styles.metaLine}><Phone size={12} /><bdi>{dealer.phone}</bdi></span>}
          {dealer.working_hours && <span className={styles.metaLine}><Clock3 size={12} />{dealer.working_hours}</span>}
          {dealer.verification_status === 'verified' && <span className={styles.badgeRow}><em className={styles.activeBadge}>تأیید شده</em></span>}
        </span>
      </button>
      <DealershipLink page="dealership-detail" slug={dealer.slug}
        className={styles.detailLink} tabIndex={copy === 'duplicate' ? -1 : 0}>
        مشاهده جزئیات <ArrowLeft size={15} />
      </DealershipLink>
    </article>
  ));

  return <section id="home-dealerships" className={styles.section} aria-label="شبکه نمایندگی‌های آزادگذر">
    <div className={styles.layout}>
      <div className={styles.mapColumn}>
        <DealershipInteractiveMap dealers={mappedDealers} selectedId={selectedId} focusId={focusId} focusRequest={focusRequest} province={province} onSelect={select} onProvinceChange={chooseProvince} reducedMotion={reducedMotion} />
        <p className={styles.mapNote}>نشانگرها مرکز تقریبی شهر را نمایش می‌دهند. <a href="/images/dealership-network/ATTRIBUTION.md">منبع نقشه</a></p>
      </div>
      <div className={styles.listColumn} dir="rtl">
        <div className={styles.listHeading}>
          <div><span className={styles.eyebrow}>شبکه آزادگذر</span><h2>نمایندگی‌ها</h2><p>{province ? `نمایندگی‌های ${province}` : 'شبکه نمایندگی‌های تأییدشده'}</p></div>
          <DealershipLink page="dealerships" className={styles.viewAll}>مشاهده همه <ArrowLeft size={14} /></DealershipLink>
        </div>
        <div ref={viewportRef} className={`${styles.sliderViewport} ${loop ? styles.looping : ''}`}
          onMouseEnter={() => setPauseHover(true)} onMouseLeave={() => setPauseHover(false)}
          onFocusCapture={() => setPauseFocus(true)}
          onBlurCapture={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) setPauseFocus(false); }}
          onPointerDown={(event) => { dragRef.current = { startY: event.clientY, scrollTop: event.currentTarget.scrollTop, dragged: false }; setPausePointer(true); }}
          onPointerMove={(event) => { const drag = dragRef.current; if (!drag || event.pointerType === 'touch') return; const delta = event.clientY - drag.startY; if (Math.abs(delta) > 5) { drag.dragged = true; if (!event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.setPointerCapture(event.pointerId); event.currentTarget.scrollTop = drag.scrollTop - delta; } }}
          onPointerUp={finishPointer} onPointerCancel={finishPointer}
          onTouchStart={() => setPausePointer(true)} onTouchEnd={() => setPausePointer(false)}
          onScroll={(event) => { if (!loop) return; const groupHeight = groupRef.current?.offsetHeight ?? 0; if (groupHeight > 0 && event.currentTarget.scrollTop >= groupHeight) event.currentTarget.scrollTop -= groupHeight; }}
          onWheel={() => { setPausePointer(true); if (wheelTimerRef.current) window.clearTimeout(wheelTimerRef.current); wheelTimerRef.current = window.setTimeout(() => setPausePointer(false), 900); }}>
          {visible.length > 0 ? <div className={styles.sliderTrack}>
            <div ref={groupRef} className={styles.sliderGroup}>{renderCards('original')}</div>
            {loop && <div className={styles.sliderGroup} aria-hidden="true">{renderCards('duplicate')}</div>}
          </div> : <div className={styles.emptyState} role="status">
            {status === 'loading' ? 'در حال دریافت نمایندگی‌ها…' : status === 'error'
              ? <>دریافت نمایندگی‌ها انجام نشد. <button type="button" className={styles.showAll} onClick={() => { setStatus('loading'); setRetry((value) => value + 1); }}>تلاش دوباره</button></>
              : province ? `در این پیش‌نمایش نمایندگی‌ای از ${province} وجود ندارد.` : 'هنوز نمایندگی تأییدشده‌ای برای نمایش ثبت نشده است.'}
          </div>}
        </div>
        {!reducedMotion && visible.length > 2 && <button type="button" className={styles.showAll} onClick={() => setAutoPlay((value) => !value)}>{autoPlay ? 'توقف حرکت کارت‌ها' : 'پخش حرکت کارت‌ها'}</button>}
        {province && <button type="button" className={styles.showAll} onClick={() => chooseProvince(null)}>برداشتن فیلتر استان</button>}
      </div>
    </div>
  </section>;
}
