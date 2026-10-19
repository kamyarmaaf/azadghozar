'use client';

import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, ChevronLeft, ChevronRight, Pause, Play, Sparkles, ShieldCheck } from 'lucide-react';
import { OptimizedImage } from '@/components/ui/optimized-image';
import { usePublicConfiguration } from '@/hooks/use-public-configuration';
import { resolveMediaUrl } from '@/lib/api';
import { toPersianNumber } from '@/lib/utils';
import { useNavigation, type PageId } from '@/stores/navigation';
import styles from './reference-home.module.css';

const root = '/images/home-reference/';
const slides = [
  { title: 'آزادگذر؛ فراتر از یک انتخاب', description: 'تجربه‌ای متفاوت از انتخاب، بررسی و دسترسی به خدمات خودرو', eyebrow: 'تجربه هوشمند خودرو', image: 'car-1-cutout.webp', action: 'مشاهده خودروها', page: 'buy' as PageId },
  { title: 'تمام اطلاعات خودروی شما، در یک هویت دیجیتال ماندگار', description: 'پرونده شخصی برای ثبت و نگهداری اطلاعات خودرو؛ به‌زودی در آزادگذر.', eyebrow: 'شناسنامه هوشمند خودرو · به‌زودی', image: 'car-2-cutout.webp', action: 'آشنایی با شناسنامه هوشمند', page: 'smart-id' as PageId },
  { title: 'فرصت‌های خاص، در رقابتی هوشمندانه', description: 'مزایده آنلاین در حال آماده‌سازی است؛ تا آن زمان خودروهای موجود را بررسی کنید.', eyebrow: 'مزایده آنلاین خودرو · به‌زودی', image: 'car-3-cutout.webp', action: 'مشاهده خودروهای موجود', page: 'buy' as PageId },
  { title: 'اعتبار در همکاری، اطمینان در انتخاب', description: 'نمایندگان معتبر خودرو را بشناسید و با اطمینان بیشتری انتخاب کنید.', eyebrow: 'شبکه حرفه‌ای آزادگذر', image: 'car-4-cutout.webp', action: 'مشاهده نمایندگان', page: 'dealerships' as PageId },
];

export function ReferenceHero() {
  const configuration = usePublicConfiguration();
  const navigateTo = useNavigation((state) => state.navigateTo);
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const [reduced, setReduced] = useState(true);
  const [hidden, setHidden] = useState(false);
  const start = useRef<{ x: number; y: number } | null>(null);
  const banners = configuration?.banners || [];
  const count = banners.length || slides.length;
  const active = index % count;
  const slide = slides[active % slides.length];
  const banner = banners[active];
  const move = (direction: number) => setIndex((current) => (current % count + direction + count) % count);

  useEffect(() => {
    const media = window.matchMedia('(prefers-reduced-motion: reduce)');
    const preference = () => setReduced(media.matches);
    const visibility = () => setHidden(document.hidden);
    preference(); visibility();
    media.addEventListener('change', preference); document.addEventListener('visibilitychange', visibility);
    return () => { media.removeEventListener('change', preference); document.removeEventListener('visibilitychange', visibility); };
  }, []);
  useEffect(() => {
    if (paused || hovered || focused || reduced || hidden || count < 2) return;
    const timer = window.setInterval(() => setIndex((current) => (current % count + 1) % count), 18000);
    return () => window.clearInterval(timer);
  }, [paused, hovered, focused, reduced, hidden, count]);

  return <section className={styles.hero} dir="rtl" aria-label="معرفی آزادگذر" aria-roledescription="اسلایدر" tabIndex={0}
    onMouseEnter={() => setHovered(true)} onMouseLeave={() => setHovered(false)}
    onFocusCapture={() => setFocused(true)} onBlurCapture={(event) => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setFocused(false); }}
    onKeyDown={(event) => { if (event.target !== event.currentTarget) return; if (event.key === 'ArrowLeft') { event.preventDefault(); move(1); } if (event.key === 'ArrowRight') { event.preventDefault(); move(-1); } }}
    onPointerDown={(event) => { start.current = { x: event.clientX, y: event.clientY }; }}
    onPointerCancel={() => { start.current = null; }}
    onPointerUp={(event) => { const from = start.current; start.current = null; if (from && Math.abs(event.clientX - from.x) > 50 && Math.abs(event.clientX - from.x) > Math.abs(event.clientY - from.y)) move(event.clientX > from.x ? 1 : -1); }}>
    {banner ? <a href={banner.target_path} className={styles.banner} aria-label={banner.title}>
      <OptimizedImage src={resolveMediaUrl(banner.image)} alt={banner.title} width={2027} height={776} sizes="100vw" priority={active === 0} />
      <h1 className="sr-only">{banner.title}</h1>
    </a> : active === 0 ? <div className={styles.intro}>
      <a className={styles.integrated} href="/cars" aria-label="مشاهده خودروها در آزادگذر"><OptimizedImage src={root + 'hero-slide-intro-v4.webp'} alt="آزادگذر؛ فراتر از یک انتخاب، تجربه متفاوت خرید و فروش خودرو" width={2027} height={776} sizes="100vw" priority /></a>
      <div className={styles.mobileIntro}><span className={styles.eyebrow}><Sparkles size={15} />{slide.eyebrow}</span><h1>{slide.title}</h1><p>{slide.description}</p><button className={styles.cta} onClick={() => navigateTo('buy')}>مشاهده خودروها <ArrowLeft size={17} /></button><OptimizedImage src={root + slide.image} alt="خودروی لوکس آزادگذر" width={1000} height={650} sizes="90vw" priority /></div>
      <h1 className={styles.desktopTitle}>آزادگذر؛ فراتر از یک انتخاب</h1>
    </div> : <div className={styles.slide} key={slide.image}>
      <div className={styles.copy}><span className={styles.eyebrow}><Sparkles size={15} />{slide.eyebrow}</span><h1>{slide.title}</h1><p>{slide.description}</p><button className={styles.cta} onClick={() => navigateTo(slide.page)}>{slide.action}<ArrowLeft size={17} /></button></div>
      <div className={styles.art}><span className={styles.number} aria-hidden="true">{toPersianNumber(active + 1).padStart(2, '۰')}</span><OptimizedImage src={root + slide.image} alt="خودروی لوکس؛ تصویر معرفی خدمات آزادگذر" width={1000} height={650} sizes="(max-width: 767px) 90vw, 50vw" /><span className={styles.float}><ShieldCheck size={24} /><span>{active === 3 ? 'شبکه نمایندگان معتبر' : 'تجربه متفاوت خودرو'}<small>انتخاب با اطمینان بیشتر</small></span></span></div>
    </div>}
    <div className={styles.controls}>
      <div className={styles.arrows}><button aria-label="اسلاید قبلی" disabled={count < 2} onClick={() => move(-1)}><ChevronRight size={19} /></button><button aria-label="اسلاید بعدی" disabled={count < 2} onClick={() => move(1)}><ChevronLeft size={19} /></button><button aria-label={paused ? 'پخش اسلایدر' : 'توقف اسلایدر'} aria-pressed={paused} onClick={() => setPaused(!paused)}>{paused ? <Play size={15} /> : <Pause size={15} />}</button></div>
      <div className={styles.dots}>{Array.from({ length: count }, (_, item) => <button key={item} aria-label={`نمایش اسلاید ${toPersianNumber(item + 1)}`} aria-current={item === active ? 'true' : undefined} onClick={() => setIndex(item)} />)}</div>
    </div>
  </section>;
}
