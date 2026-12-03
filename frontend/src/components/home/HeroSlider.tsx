'use client';

import dynamic from 'next/dynamic';
import Image from 'next/image';
import {
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  Fingerprint,
  Gavel,
  Pause,
  Play,
  ShieldCheck,
} from 'lucide-react';
import {
  Component,
  useCallback,
  useEffect,
  useRef,
  useState,
  type AnimationEvent,
  type PointerEvent,
  type ReactNode,
} from 'react';
import { heroSlides, type HeroVisual } from '@/components/home/heroSlides';
import type { Hero3DTransition } from '@/components/home/HeroCar3D';
import { cn, toPersianNumber } from '@/lib/utils';
import { useNavigation } from '@/stores/navigation';
import { resolveMediaUrl } from '@/lib/api';
import type { PublicConfiguration } from '@/lib/operations-api';
import './hero-slider.css';
import { allowsHero3D } from '@/lib/hero-performance';

const HeroCar3D = dynamic(() => import('@/components/home/HeroCar3D'), { ssr: false });

class HeroSceneBoundary extends Component<{
  children: ReactNode;
  onError: () => void;
}, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch() {
    this.props.onError();
  }

  render() {
    return this.state.failed ? null : this.props.children;
  }
}

function loopIndex(index: number, count: number) {
  return (index + count) % count;
}

function SlideVisual({ type }: { type: HeroVisual }) {
  if (type === 'smart-id') {
    return (
      <div className="hero-float-card hero-float-card--smart" aria-hidden="true">
        <span className="flex size-8 items-center justify-center rounded-xl bg-[#183b56] text-white">
          <Fingerprint className="size-4" />
        </span>
        <span>
          <strong>هویت دیجیتال خودرو</strong>
          <small>اطلاعات همیشه در دسترس</small>
        </span>
      </div>
    );
  }

  if (type === 'auction') {
    return (
      <div className="hero-float-card hero-float-card--auction" aria-hidden="true">
        <span className="flex size-8 items-center justify-center rounded-xl bg-[#987358] text-white">
          <Gavel className="size-4" />
        </span>
        <span>
          <strong>مزایده آنلاین خودرو</strong>
          <small>رقابتی شفاف و آنلاین</small>
        </span>
      </div>
    );
  }

  if (type === 'dealers') {
    return (
      <div className="hero-float-card hero-float-card--dealers" aria-hidden="true">
        <span className="flex size-8 items-center justify-center rounded-xl bg-[#183b56] text-white">
          <ShieldCheck className="size-4" />
        </span>
        <span>
          <strong>شبکه نمایندگان معتبر</strong>
          <small>همکاری حرفه‌ای و مطمئن</small>
        </span>
      </div>
    );
  }

  return null;
}

function supportsWebGL() {
  try {
    const canvas = document.createElement('canvas');
    const context = canvas.getContext('webgl2') || canvas.getContext('webgl');
    context?.getExtension('WEBGL_lose_context')?.loseContext();
    return Boolean(context);
  } catch {
    return false;
  }
}

export function HeroSlider({
  footerFadeColor,
  footerFadeTransitionMs,
  banners = [],
  allow3D = true,
}: {
  footerFadeColor: string;
  footerFadeTransitionMs: number;
  banners?: PublicConfiguration['banners'];
  allow3D?: boolean;
}) {
  const navigateTo = useNavigation((state) => state.navigateTo);
  const [activeIndex, setActiveIndex] = useState(0);
  const [transition, setTransition] = useState<Hero3DTransition | null>(null);
  const [isTransitioning, setIsTransitioning] = useState(false);
  const [progressCycle, setProgressCycle] = useState(0);
  const [hoverPaused, setHoverPaused] = useState(false);
  const [focusPaused, setFocusPaused] = useState(false);
  const [documentPaused, setDocumentPaused] = useState(false);
  const [userPaused, setUserPaused] = useState(false);
  const [reducedMotion, setReducedMotion] = useState(false);
  const [dataSaver, setDataSaver] = useState(false);
  const [eligible3D, setEligible3D] = useState(false);
  const [idleReady, setIdleReady] = useState(false);
  const [inViewport, setInViewport] = useState(true);
  const sectionRef = useRef<HTMLElement>(null);
  const webGLSupport = useRef<boolean | null>(null);
  const [webGLAvailable, setWebGLAvailable] = useState<boolean | null>(null);
  const [sceneReady, setSceneReady] = useState(false);
  const [sceneFailed, setSceneFailed] = useState(false);
  const [manualAnnouncement, setManualAnnouncement] = useState('');
  const pointerStart = useRef<{
    x: number;
    y: number;
    id: number;
    captured: boolean;
  } | null>(null);
  const transitionToken = useRef(0);
  const manualNavigation = useRef(false);
  const transitionRef = useRef<Hero3DTransition | null>(null);
  const videoRef = useRef<HTMLVideoElement>(null);

  const items = banners.length ? banners : heroSlides;
  const slideCount = items.length;
  const activeSlide = heroSlides[activeIndex % heroSlides.length];
  const banner = banners[activeIndex];
  const videoUrl = resolveMediaUrl(banner?.video);
  const isIntegratedBanner = Boolean(banner);
  const shouldRender3D = allow3D && !isIntegratedBanner && idleReady && eligible3D && webGLAvailable === true && !sceneFailed;
  const visualReady = isIntegratedBanner || webGLAvailable !== null && (!shouldRender3D || sceneReady);
  const motionReady = shouldRender3D && sceneReady;
  const paused = hoverPaused
    || focusPaused
    || documentPaused
    || !inViewport
    || userPaused
    || reducedMotion
    || isTransitioning
    || !visualReady
    || slideCount < 2;

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    if (webGLAvailable !== null && !reducedMotion && !dataSaver && !documentPaused && !userPaused && inViewport) {
      void video.play().catch(() => {});
    } else {
      video.pause();
    }
  }, [videoUrl, activeIndex, webGLAvailable, reducedMotion, dataSaver, documentPaused, userPaused, inViewport]);

  useEffect(() => {
    const element = sectionRef.current;
    if (!element || !('IntersectionObserver' in window)) return;
    const observer = new IntersectionObserver(([entry]) => setInViewport(entry.isIntersecting));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!allow3D || isIntegratedBanner || !eligible3D || !inViewport || documentPaused) return;
    if ('requestIdleCallback' in window) {
      const id = window.requestIdleCallback(() => setIdleReady(true), { timeout: 3000 });
      return () => window.cancelIdleCallback(id);
    }
    const id = setTimeout(() => setIdleReady(true), 1000);
    return () => clearTimeout(id);
  }, [allow3D, isIntegratedBanner, eligible3D, inViewport, documentPaused]);

  useEffect(() => {
    const media = window.matchMedia('(prefers-reduced-motion: reduce)');
    const desktop = window.matchMedia('(min-width: 1024px)');
    const connection = (navigator as Navigator & {
      connection?: EventTarget & { saveData?: boolean; effectiveType?: string };
    }).connection;
    const updatePreferences = () => {
      setReducedMotion(media.matches);
      setDataSaver(Boolean(connection?.saveData));
      const enabled = allowsHero3D({ width: window.innerWidth, reducedMotion: media.matches, saveData: Boolean(connection?.saveData), effectiveType: connection?.effectiveType });
      setEligible3D(enabled);
      setWebGLAvailable(enabled && (webGLSupport.current ??= supportsWebGL()));
    };
    const updateVisibility = () => setDocumentPaused(document.hidden);

    updatePreferences();
    updateVisibility();
    desktop.addEventListener('change', updatePreferences);
    media.addEventListener('change', updatePreferences);
    connection?.addEventListener('change', updatePreferences);
    document.addEventListener('visibilitychange', updateVisibility);

    return () => {
      desktop.removeEventListener('change', updatePreferences);
      media.removeEventListener('change', updatePreferences);
      connection?.removeEventListener('change', updatePreferences);
      document.removeEventListener('visibilitychange', updateVisibility);
    };
  }, []);

  const finishTransition = useCallback(() => {
    setTransition(null);
    setIsTransitioning(false);
    setProgressCycle((cycle) => cycle + 1);
  }, []);

  useEffect(() => {
    transitionRef.current = transition;
  }, [transition]);

  const handleSceneError = useCallback(() => {
    const pendingTransition = transitionRef.current;
    if (pendingTransition) setActiveIndex(pendingTransition.targetIndex);
    setSceneFailed(true);
    setSceneReady(false);
    finishTransition();
  }, [finishTransition]);

  useEffect(() => {
    if (!shouldRender3D) {
      const pendingTransition = transitionRef.current;
      if (pendingTransition) setActiveIndex(pendingTransition.targetIndex);
      setSceneReady(false);
      if (pendingTransition) finishTransition();
    }
  }, [finishTransition, shouldRender3D]);

  useEffect(() => {
    if (!shouldRender3D || sceneReady || documentPaused) return;

    // A slow or blocked GLB must never freeze the whole carousel on its poster.
    const loadWatchdog = window.setTimeout(handleSceneError, 120_000);
    return () => window.clearTimeout(loadWatchdog);
  }, [documentPaused, handleSceneError, sceneReady, shouldRender3D]);

  useEffect(() => {
    if (!isTransitioning || !transition || documentPaused) return;

    const watchdog = window.setTimeout(handleSceneError, 6500);
    return () => window.clearTimeout(watchdog);
  }, [documentPaused, handleSceneError, isTransitioning, transition]);

  const reachTransitionMidpoint = useCallback((index: number) => {
    setActiveIndex(index);
    if (manualNavigation.current) {
      setManualAnnouncement(`اسلاید ${toPersianNumber(index + 1)} از ${toPersianNumber(heroSlides.length)}: ${heroSlides[index].title}`);
    }
  }, []);

  const changeSlide = (nextIndex: number, direction: 1 | -1, manual = true) => {
    const normalizedIndex = loopIndex(nextIndex, slideCount);
    if (normalizedIndex === activeIndex || isTransitioning) return;
    manualNavigation.current = manual;

    if (!motionReady) {
      setActiveIndex(normalizedIndex);
      setProgressCycle((cycle) => cycle + 1);
      if (manual) {
        setManualAnnouncement(`اسلاید ${toPersianNumber(normalizedIndex + 1)} از ${toPersianNumber(slideCount)}: ${items[normalizedIndex].title}`);
      }
      return;
    }

    transitionToken.current += 1;
    setIsTransitioning(true);
    setTransition({
      token: transitionToken.current,
      targetIndex: normalizedIndex,
      direction,
    });
  };

  const showNext = (manual = true) => changeSlide(activeIndex + 1, 1, manual);
  const showPrevious = () => changeSlide(activeIndex - 1, -1, true);

  const handleIndicatorClick = (index: number) => {
    if (index === activeIndex) return;
    const forwardDistance = loopIndex(index - activeIndex, slideCount);
    const backwardDistance = loopIndex(activeIndex - index, slideCount);
    changeSlide(index, forwardDistance <= backwardDistance ? 1 : -1, true);
  };

  const handleProgressEnd = (event: AnimationEvent<HTMLSpanElement>) => {
    if (event.animationName !== 'hero-progress' || paused || isTransitioning) return;
    showNext(false);
  };

  const handlePointerDown = (event: PointerEvent<HTMLElement>) => {
    setFocusPaused(false);
    if (event.pointerType === 'mouse') return;
    if ((event.target as Element).closest('button, a, input, select, textarea, video')) return;
    pointerStart.current = {
      x: event.clientX,
      y: event.clientY,
      id: event.pointerId,
      captured: false,
    };
  };

  const handlePointerMove = (event: PointerEvent<HTMLElement>) => {
    const start = pointerStart.current;
    if (!start || start.id !== event.pointerId || start.captured) return;

    const distanceX = event.clientX - start.x;
    const distanceY = event.clientY - start.y;
    if (Math.abs(distanceX) < 12 || Math.abs(distanceX) <= Math.abs(distanceY)) return;

    event.currentTarget.setPointerCapture(event.pointerId);
    start.captured = true;
  };

  const handlePointerUp = (event: PointerEvent<HTMLElement>) => {
    const start = pointerStart.current;
    if (!start || event.pointerType === 'mouse') return;
    const distanceX = event.clientX - start.x;
    const distanceY = event.clientY - start.y;
    pointerStart.current = null;
    if (start.captured && event.currentTarget.hasPointerCapture(start.id)) {
      event.currentTarget.releasePointerCapture(start.id);
    }
    if (Math.abs(distanceX) < 48 || Math.abs(distanceX) <= Math.abs(distanceY)) return;
    if (distanceX < 0) showNext();
    else showPrevious();
  };

  const Icon = activeSlide.icon;

  return (
    <section
      ref={sectionRef}
      dir="rtl"
      data-home-hero
      aria-roledescription="اسلایدر"
      aria-label="معرفی خدمات آزادگذر"
      data-paused={paused ? 'true' : 'false'}
      data-visual-mode={shouldRender3D
        ? (sceneReady ? '3d' : 'loading-3d')
        : sceneFailed
          ? 'fallback-error'
          : reducedMotion
            ? 'fallback-reduced-motion'
            : dataSaver
              ? 'fallback-data-saver'
              : 'fallback-webgl'}
      className={cn(
        'hero-slider relative isolate touch-pan-y overflow-hidden bg-[#f8f7f5] text-[#26313b]',
        isIntegratedBanner
          ? 'min-h-0'
          : 'min-h-[820px] sm:min-h-[760px] lg:min-h-[700px] xl:min-h-[760px]',
      )}
      onMouseEnter={() => setHoverPaused(true)}
      onMouseLeave={() => setHoverPaused(false)}
      onFocusCapture={(event) => {
        if (event.target instanceof HTMLElement && event.target.matches(':focus-visible')) setFocusPaused(true);
      }}
      onBlurCapture={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setFocusPaused(false);
      }}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={(event) => {
        const start = pointerStart.current;
        pointerStart.current = null;
        if (start?.captured && event.currentTarget.hasPointerCapture(start.id)) {
          event.currentTarget.releasePointerCapture(start.id);
        }
      }}
      onLostPointerCapture={() => {
        pointerStart.current = null;
      }}
      onKeyDown={(event) => {
        if (event.target instanceof HTMLVideoElement) return;
        if (event.key === 'ArrowLeft') {
          event.preventDefault();
          showNext();
        }
        if (event.key === 'ArrowRight') {
          event.preventDefault();
          showPrevious();
        }
      }}
    >
      {banner ? (
        videoUrl ? (
          <div className="relative bg-[#f3f4f5]">
            <h1 className="sr-only">{banner.title}</h1>
            <video key={banner.id} ref={videoRef} src={videoUrl} poster={resolveMediaUrl(banner.image) || undefined}
              aria-label={banner.title} muted playsInline loop controls preload="none"
              className="block aspect-[2027/776] w-full bg-[#f3f4f5] object-contain" />
            <div className="site-container flex justify-end py-2">
              <a href={banner.target_path} className="text-sm font-semibold text-[#183b56] hover:underline">{banner.title} <ArrowLeft className="inline size-4" aria-hidden="true" /></a>
            </div>
          </div>
        ) : (
          <a href={banner.target_path} className="relative block aspect-[2027/776] w-full bg-[#f3f4f5]">
            {banner.image && <Image src={resolveMediaUrl(banner.image)} alt={banner.image_alt || banner.title} fill unoptimized priority={activeIndex === 0} sizes="100vw" className="object-contain" />}
            <h1 className="sr-only">{banner.title}</h1>
          </a>
        )
      ) : (
        <>
          <div className="absolute inset-0 -z-20 bg-[radial-gradient(circle_at_18%_22%,rgba(24,59,86,0.08),transparent_30%),radial-gradient(circle_at_78%_76%,rgba(152,115,88,0.08),transparent_32%)]" />
          <div className="absolute inset-x-0 bottom-0 -z-10 h-36 bg-gradient-to-t from-[#ede5dc]/55 to-transparent" />
          <span className="absolute -left-24 top-14 -z-10 size-72 rounded-full border border-[#183b56]/[0.06] sm:size-96" aria-hidden="true" />
          <span className="absolute right-[46%] top-16 -z-10 h-28 w-px bg-gradient-to-b from-transparent via-[#987358]/30 to-transparent lg:h-64" aria-hidden="true" />

          <div className="site-container flex min-h-[820px] flex-col pb-24 pt-8 sm:min-h-[760px] sm:pt-12 lg:min-h-[700px] lg:flex-row lg:items-center lg:gap-8 lg:pb-24 lg:pt-10 xl:min-h-[760px] xl:gap-14">
        <div
          className="relative z-30 flex shrink-0 flex-col lg:w-[42%]"
          role="group"
          aria-roledescription="اسلاید"
          aria-label={`${toPersianNumber(activeIndex + 1)} از ${toPersianNumber(heroSlides.length)}`}
        >
          <div key={`content-${activeSlide.id}`} className="hero-content-enter">
            <div className="mb-4 inline-flex w-fit items-center gap-2 rounded-full border border-[#987358]/20 bg-white/80 px-3 py-1.5 text-[11px] font-semibold text-[#987358] shadow-[0_6px_20px_rgba(38,49,59,0.05)] sm:text-xs">
              <Icon className="size-3.5" aria-hidden="true" />
              {activeSlide.eyebrow}
            </div>
            <h1 className="max-w-xl text-3xl font-black leading-[1.45] tracking-[-0.02em] text-[#183b56] sm:text-4xl lg:text-[2.675rem] xl:text-5xl">
              {activeSlide.id === 'auction' ? (
                <>
                  فرصت‌های خاص،
                  <span className="block">در رقابتی هوشمندانه</span>
                </>
              ) : activeSlide.title}
            </h1>
            <p className="mt-4 max-w-lg text-sm leading-7 text-[#686f73] sm:text-base sm:leading-8">
              {activeSlide.description}
            </p>
            <div className="mt-6 flex w-full flex-col gap-2.5 sm:w-auto sm:flex-row sm:items-center">
              <button
                type="button"
                onClick={() => navigateTo(activeSlide.primaryAction.page)}
                className="inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-[#183b56] px-5 text-sm font-bold text-white shadow-[0_10px_24px_rgba(24,59,86,0.14)] transition-[transform,background-color,box-shadow] hover:-translate-y-0.5 hover:bg-[#214c6c] hover:shadow-[0_14px_28px_rgba(24,59,86,0.18)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#183b56] focus-visible:ring-offset-2 sm:w-auto"
              >
                {activeSlide.primaryAction.label}
                <ArrowLeft className="size-4" aria-hidden="true" />
              </button>
              {activeSlide.secondaryAction && (
                <button
                  type="button"
                  onClick={() => navigateTo(activeSlide.secondaryAction!.page)}
                  className="inline-flex min-h-12 w-full items-center justify-center rounded-xl border border-[#183b56]/15 bg-white/75 px-5 text-sm font-bold text-[#183b56] transition-colors hover:border-[#183b56]/30 hover:bg-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#183b56] focus-visible:ring-offset-2 sm:w-auto"
                >
                  {activeSlide.secondaryAction.label}
                </button>
              )}
            </div>
            <div dir="ltr" className="mt-7 flex items-center justify-end gap-4 text-[10px] font-medium tracking-[0.12em] text-[#687384] sm:text-[11px]">
              <span>{activeSlide.car.modelLabel}</span>
              <span className="border-l border-[#183b56]/15 pl-4 text-[#8b6534]">{activeSlide.car.colorLabel}</span>
            </div>
          </div>
        </div>

        <div
          className="relative mt-5 h-[270px] min-h-0 flex-1 sm:mt-7 sm:h-[330px] lg:mt-0 lg:h-[430px] lg:w-[58%]"
          role="img"
          aria-label={activeSlide.car.fallbackAlt}
        >
          <span className="hero-slide-number" aria-hidden="true">{activeSlide.number}</span>
          <span className="absolute bottom-[14%] left-[10%] right-[6%] h-px bg-gradient-to-r from-transparent via-[#183b56]/15 to-transparent" aria-hidden="true" />
          <span className="hero-contact-shadow z-[5]" aria-hidden="true" />

          <div
            className={cn(
              'hero-3d-poster absolute inset-0 z-10 transition-opacity duration-300',
              sceneReady && shouldRender3D ? 'pointer-events-none opacity-0' : 'opacity-100',
            )}
            aria-hidden="true"
          >
            {/* Responsive files are prebuilt for Django export; no image server is needed. */}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={activeSlide.car.fallbackImage}
              srcSet={activeSlide.car.fallbackSrcSet}
              alt=""
              width={1440}
              height={720}
              fetchPriority={activeIndex === 0 ? 'high' : 'auto'}
              loading="eager"
              decoding="async"
              sizes="(max-width: 767px) 92vw, (max-width: 1199px) 58vw, 52vw"
              className="absolute inset-0 size-full object-contain object-center drop-shadow-[0_22px_22px_rgba(31,41,51,0.12)]"
            />
          </div>

          {shouldRender3D && (
            <div
              className={cn(
                'hero-3d-canvas absolute inset-0 z-20 transition-opacity duration-300',
                sceneReady ? 'opacity-100' : 'pointer-events-none opacity-0',
              )}
              aria-hidden="true"
            >
              <HeroSceneBoundary onError={handleSceneError}>
                <HeroCar3D
                  initialIndex={activeIndex}
                  paused={paused}
                  transition={transition}
                  onMidpoint={reachTransitionMidpoint}
                  onComplete={finishTransition}
                  onReady={() => setSceneReady(true)}
                  onError={handleSceneError}
                />
              </HeroSceneBoundary>
            </div>
          )}
          <SlideVisual type={activeSlide.visual} />
        </div>
          </div>
        </>
      )}

      {!isIntegratedBanner && <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 bottom-0 z-[5] h-36 transition-[background] ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none sm:h-40 lg:h-44"
        style={{
          background: `linear-gradient(to bottom, transparent 0%, ${footerFadeColor} 100%)`,
          transitionDuration: `${footerFadeTransitionMs}ms`,
        }}
      />}

      <div className={cn(
        'inset-x-0 z-40',
        slideCount < 2 && 'hidden',
        isIntegratedBanner
          ? 'relative bg-[#f8f7f5] py-2 sm:py-3'
          : 'absolute bottom-5 sm:bottom-7 lg:bottom-8',
      )}>
        <div className="site-container flex items-center justify-between gap-4">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={showPrevious}
              disabled={isTransitioning}
              aria-label="اسلاید قبلی"
              className="flex size-11 items-center justify-center rounded-full border border-[#183b56]/10 bg-white/85 text-[#183b56] shadow-[0_6px_20px_rgba(38,49,59,0.06)] transition-colors hover:bg-[#183b56] hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#183b56] disabled:cursor-wait disabled:opacity-55"
            >
              <ChevronRight className="size-4.5" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={() => showNext()}
              disabled={isTransitioning}
              aria-label="اسلاید بعدی"
              className="flex size-11 items-center justify-center rounded-full border border-[#183b56]/10 bg-white/85 text-[#183b56] shadow-[0_6px_20px_rgba(38,49,59,0.06)] transition-colors hover:bg-[#183b56] hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#183b56] disabled:cursor-wait disabled:opacity-55"
            >
              <ChevronLeft className="size-4.5" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={() => setUserPaused((value) => !value)}
              aria-pressed={userPaused}
              aria-label={userPaused ? 'ادامه پخش خودکار اسلایدها' : 'توقف پخش خودکار اسلایدها'}
              className="flex size-11 items-center justify-center rounded-full border border-[#183b56]/10 bg-white/85 text-[#183b56] shadow-[0_6px_20px_rgba(38,49,59,0.06)] transition-colors hover:bg-[#183b56] hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#183b56]"
            >
              {userPaused
                ? <Play className="size-4 fill-current" aria-hidden="true" />
                : <Pause className="size-4 fill-current" aria-hidden="true" />}
            </button>
          </div>

          <div className="flex flex-1 items-center justify-end gap-0 sm:max-w-sm" role="group" aria-label="انتخاب اسلاید">
            {items.map((slide, index) => (
              <button
                key={slide.id}
                type="button"
                aria-current={index === activeIndex ? 'true' : undefined}
                aria-label={`اسلاید ${toPersianNumber(index + 1)}: ${slide.title}`}
                onClick={() => handleIndicatorClick(index)}
                disabled={isTransitioning}
                className={cn(
                  'group flex h-11 min-w-0 shrink-1 items-center justify-center px-1 transition-[width] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#183b56] focus-visible:ring-offset-2',
                  index === activeIndex ? 'w-16 sm:w-24' : 'w-11',
                )}
              >
                <span className="relative block h-1.5 w-full overflow-hidden rounded-full bg-[#183b56]/10 transition-colors group-hover:bg-[#183b56]/20">
                  {index === activeIndex && !reducedMotion && !isTransitioning && visualReady && (
                    <span
                      key={`progress-${activeSlide.id}-${progressCycle}`}
                      className="hero-progress-fill absolute inset-0 origin-right rounded-full bg-[#987358]"
                      style={videoUrl ? { animationDuration: '12s' } : undefined}
                      onAnimationEnd={handleProgressEnd}
                    />
                  )}
                </span>
              </button>
            ))}
          </div>
        </div>
      </div>

      <p className="sr-only" aria-live="polite" aria-atomic="true">{manualAnnouncement}</p>
    </section>
  );
}
