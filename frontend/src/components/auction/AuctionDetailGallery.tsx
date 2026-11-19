'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Image from 'next/image';
import { ChevronLeft, ChevronRight, Images, Maximize2, X } from 'lucide-react';
import { toPersianNumber } from '@/lib/utils';

type Props = { images: string[]; title: string };

export function AuctionDetailGallery({ images, title }: Props) {
  const [selected, setSelected] = useState(0);
  const [fullscreen, setFullscreen] = useState(false);
  const touchStart = useRef<number | null>(null);
  const closeButton = useRef<HTMLButtonElement | null>(null);
  const opener = useRef<HTMLButtonElement | null>(null);
  const current = Math.min(selected, Math.max(images.length - 1, 0));
  const move = useCallback((direction: number) => setSelected((index) => (index + direction + images.length) % images.length), [images.length]);

  useEffect(() => {
    if (!fullscreen) return;
    const previousOverflow = document.body.style.overflow;
    const trigger = opener.current;
    document.body.style.overflow = 'hidden';
    closeButton.current?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setFullscreen(false);
      if (images.length > 1 && event.key === 'ArrowLeft') move(-1);
      if (images.length > 1 && event.key === 'ArrowRight') move(1);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => { window.removeEventListener('keydown', onKeyDown); document.body.style.overflow = previousOverflow; trigger?.focus(); };
  }, [fullscreen, images.length, move]);

  const swipeEnd = (end: number) => {
    if (touchStart.current !== null && images.length > 1 && Math.abs(end - touchStart.current) > 45) {
      move(end < touchStart.current ? 1 : -1);
    }
    touchStart.current = null;
  };

  return <>
    <section aria-label="گالری تصاویر خودرو" className="min-w-0 rounded-[24px] border border-[#E8E1D8] bg-white p-2.5 shadow-[0_12px_30px] shadow-brand/10 sm:p-3">
      <div className="relative h-[250px] overflow-hidden rounded-[18px] bg-[#F1EFEB] min-[375px]:h-[280px] sm:aspect-[16/10] sm:h-auto lg:aspect-[16/10]">
        {images.length > 0 ? <Image src={images[current]} alt={`${title}، تصویر ${toPersianNumber(current + 1)}`} fill unoptimized fetchPriority="high" sizes="(min-width: 1024px) 58vw, (min-width: 640px) 90vw, 100vw" className="object-contain" /> : <div className="flex size-full items-center justify-center text-sm text-text-secondary">تصاویر خودرو پس از انتشار مزایده نمایش داده می‌شوند.</div>}
        {images.length > 0 && <button ref={opener} type="button" onClick={() => setFullscreen(true)} aria-label="نمایش بزرگ تصویر خودرو" className="absolute left-3 top-3 flex size-9 items-center justify-center rounded-full bg-white/95 text-brand shadow-sm transition hover:bg-white"><Maximize2 className="size-4" /></button>}
        {images.length > 1 && <>
          <button type="button" onClick={() => move(-1)} aria-label="تصویر قبلی" className="absolute right-2 top-1/2 flex size-9 -translate-y-1/2 items-center justify-center rounded-full bg-white/95 text-brand shadow-sm sm:right-3"><ChevronRight className="size-5" /></button>
          <button type="button" onClick={() => move(1)} aria-label="تصویر بعدی" className="absolute left-2 top-1/2 flex size-9 -translate-y-1/2 items-center justify-center rounded-full bg-white/95 text-brand shadow-sm sm:left-3"><ChevronLeft className="size-5" /></button>
        </>}
        <div className="absolute inset-x-12 top-0 bottom-0 touch-pan-y" onTouchStart={(event) => { touchStart.current = event.touches[0].clientX; }} onTouchEnd={(event) => swipeEnd(event.changedTouches[0].clientX)} aria-hidden="true" />
      </div>
      {images.length > 1 && <div className="mt-2.5 flex gap-1.5 overflow-x-auto pb-1 scrollbar-hide sm:gap-2.5" aria-label="تصاویر بندانگشتی">
        {images.map((image, index) => <button type="button" key={`${image}-${index}`} onClick={() => setSelected(index)} aria-label={`نمایش تصویر ${toPersianNumber(index + 1)}`} aria-pressed={current === index} className={`relative size-[60px] shrink-0 overflow-hidden rounded-[10px] border-2 bg-[#F1EFEB] sm:h-[74px] sm:w-[92px] ${current === index ? 'border-gold' : 'border-transparent'}`}><Image src={image} alt="" fill unoptimized sizes="(min-width:640px) 92px, 60px" className="object-cover" /></button>)}
      </div>}
      {images.length > 0 && <div className="mt-3 flex items-center justify-between border-t border-[#E8E1D8] px-1 pt-3 text-xs text-text-secondary"><span className="flex items-center gap-2"><Images className="size-4 text-gold-dark" />{toPersianNumber(images.length)} تصویر ثبت‌شده</span>{images.length > 0 && <button type="button" onClick={() => setFullscreen(true)} className="font-semibold text-brand underline-offset-4 hover:underline">مشاهده گالری کامل</button>}</div>}
    </section>
    {fullscreen && images.length > 0 && <div dir="ltr" role="dialog" aria-modal="true" aria-label="نمایش بزرگ تصاویر خودرو" className="fixed inset-0 z-[110] flex items-center justify-center bg-brand p-3 sm:p-8">
      <button ref={closeButton} type="button" onClick={() => setFullscreen(false)} aria-label="بستن گالری" className="absolute right-4 top-4 z-10 flex size-10 items-center justify-center rounded-full bg-white text-brand"><X className="size-5" /></button>
      <div className="relative h-[82vh] w-full max-w-7xl" onTouchStart={(event) => { touchStart.current = event.touches[0].clientX; }} onTouchEnd={(event) => swipeEnd(event.changedTouches[0].clientX)}><Image src={images[current]} alt={`${title}، تصویر ${toPersianNumber(current + 1)}`} fill unoptimized sizes="100vw" className="object-contain" /></div>
      {images.length > 1 && <><button type="button" onClick={() => move(-1)} aria-label="تصویر قبلی" className="absolute left-3 top-1/2 flex size-10 -translate-y-1/2 items-center justify-center rounded-full bg-white text-brand sm:left-8"><ChevronLeft className="size-5" /></button><button type="button" onClick={() => move(1)} aria-label="تصویر بعدی" className="absolute right-3 top-1/2 flex size-10 -translate-y-1/2 items-center justify-center rounded-full bg-white text-brand sm:right-8"><ChevronRight className="size-5" /></button></>}
      <span dir="rtl" className="absolute bottom-4 rounded-full bg-white/15 px-3 py-1 text-xs text-white">{toPersianNumber(current + 1)} / {toPersianNumber(images.length)}</span>
    </div>}
  </>;
}
