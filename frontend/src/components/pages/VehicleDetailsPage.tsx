'use client';
import { useFavoriteStatuses } from '@/hooks/use-favorite-page';

import { vehicleSpecLabel } from '@/lib/listing-api';
import { recordContact } from '@/lib/operations-api';

import { useEffect, useMemo, useState } from 'react';
import useEmblaCarousel from 'embla-carousel-react';
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from '@/components/ui/accordion';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { PublicListingCard } from '@/components/vehicle/PublicListingCard';
import { BrandLogo } from '@/components/brand/BrandLogo';
import { usePublicConfiguration } from '@/hooks/use-public-configuration';
import { resolveMediaUrl } from '@/lib/api';
import { ArrowLeft, ArrowRight, Check, ChevronLeft, ChevronRight, GitCompareArrows, Heart, ImageIcon, Loader2, MapPin, Maximize2, MessageSquare, Phone, RefreshCw, Share2, X } from 'lucide-react';
import {
  fetchVehicleListing, fetchVehicleListings, listingImageUrl,
  type PublicListingSummary,
  type VehicleListing,
} from '@/lib/listing-api';
import { formatMileage, formatPrice, toPersianNumber } from '@/lib/utils';
import { useNavigation } from '@/stores/navigation';
import { useAuth } from '@/stores/auth';
import { MAX_COMPARISON_ITEMS, useComparison } from '@/stores/comparison';
import { useFavorites } from '@/stores/favorites';
import { toast } from '@/hooks/use-toast';
import { OptimizedImage } from '@/components/ui/optimized-image';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { ListingConversationsPanel } from '@/components/dashboard/ListingConversationsPanel';
import { VisitRequestSection } from '@/components/vehicle/VisitRequestSection';
const surface = 'rounded-[22px] border border-[#E9E2D8] bg-[#FFFEFC] shadow-[0_8px_28px_rgba(65,42,26,0.045)]';
const iconButton = 'size-10 rounded-full border-[#E9E2D8] text-[#775842] hover:bg-[#F5EEE7]';
const similarListingLimit = 8;

function reducedMotion() {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function SellerIdentity({ vehicle, className }: { vehicle: VehicleListing; className: string }) {
  const name = vehicle.business_name || vehicle.owner_name;
  return <div className={`${className} min-w-0 items-center gap-2 md:gap-3`}>
    {vehicle.owner_business_logo ? (
      <OptimizedImage src={resolveMediaUrl(vehicle.owner_business_logo)} alt="" width={96} height={96} sizes="48px" className="size-8 shrink-0 rounded-full object-cover md:size-12" />
    ) : (
      <span className="grid size-8 shrink-0 place-items-center rounded-full bg-[#E9DED1] text-xs font-black text-[#694A34] md:size-12 md:text-lg">{name.charAt(0)}</span>
    )}
    <div className="min-w-0">
      <p className="truncate text-sm font-bold">{name}</p>
      <p className="truncate text-xs text-[#82776D]">{[vehicle.owner_role_label, vehicle.city].filter(Boolean).join(' · ')}</p>
    </div>
  </div>;
}

function listingPrice(listing: { price: number | null }): string {
  return listing.price === null ? 'برای قیمت تماس بگیرید' : formatPrice(listing.price);
}

export function VehicleDetailsPage() {
  const { navigateTo, pageData } = useNavigation();
  const settings = usePublicConfiguration()?.settings;
  const isAuthenticated = useAuth((state) => state.isAuthenticated);
  const currentUser = useAuth((state) => state.currentUser);
  const favoriteIds = useFavorites((state) => state.favoriteIds);
  const mutatingFavoriteIds = useFavorites((state) => state.mutatingIds);
  const toggleListingFavorite = useFavorites((state) => state.toggleFavorite);
  const comparisonIds = useComparison((state) => state.selectedIds);
  const toggleComparison = useComparison((state) => state.toggle);
  const listingId = Number(pageData?.vehicleId);
  const [vehicle, setVehicle] = useState<VehicleListing | null>(null);
  const [similarVehicles, setSimilarVehicles] = useState<PublicListingSummary[]>([]);
  useFavoriteStatuses([listingId, ...similarVehicles.map(item => item.id)]);
  const [similarStatus, setSimilarStatus] = useState<'loading' | 'ready' | 'unavailable'>('loading');
  const [activeImage, setActiveImage] = useState(0);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [reloadVersion, setReloadVersion] = useState(0);
  const [messagesOpen, setMessagesOpen] = useState(false);
  const [galleryOpen, setGalleryOpen] = useState(false);
  const [similarRef, similarCarousel] = useEmblaCarousel({ direction: 'rtl', align: 'start', dragFree: true });

  const openMessages = () => {
    if (!isAuthenticated) {
      toast({ title: 'ابتدا وارد حساب شوید', description: 'برای پیام دادن به صاحب آگهی وارد شوید.' });
      navigateTo('login');
      return;
    }
    setMessagesOpen(true);
  };

  useEffect(() => {
    if (!Number.isInteger(listingId) || listingId <= 0) {
      return;
    }
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      setIsLoading(true);
      setSimilarVehicles([]);
      setSimilarStatus('loading');
      void fetchVehicleListing(listingId, controller.signal)
      .then(async (listing) => {
        if (controller.signal.aborted) return;
        setVehicle(listing);
        setActiveImage(0);
        setLoadError('');
        setIsLoading(false);
        const query = { pageSize: similarListingLimit + 1, summary: true, signal: controller.signal } as const;
        const filters = [
          { brand: listing.brand_name.trim() },
          { bodyType: listing.body_type.trim() },
        ].filter(({ brand, bodyType }) => brand || bodyType);
        const pages = await Promise.allSettled(
          filters.map((filter) => fetchVehicleListings({ ...query, ...filter })),
        );
        if (controller.signal.aborted) return;

        const matches = new Map<number, PublicListingSummary>();
        for (const page of pages) {
          if (page.status !== 'fulfilled') continue;
          for (const item of page.value.results) {
            if (item.id !== listing.id) matches.set(item.id, item);
          }
        }
        setSimilarVehicles(Array.from(matches.values()).slice(0, similarListingLimit));
        setSimilarStatus(pages.some((page) => page.status === 'rejected') ? 'unavailable' : 'ready');
      })
      .catch((error) => {
        if (controller.signal.aborted) return;
        setVehicle(null);
        setLoadError(error instanceof Error ? error.message : 'دریافت جزئیات آگهی انجام نشد.');
        setIsLoading(false);
      });
    }, 0);
    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [listingId, reloadVersion]);


  const images = useMemo(
    () => vehicle?.image_files.map((_, index) => listingImageUrl(vehicle, index)) ?? [],
    [vehicle],
  );
  const isFavorite = favoriteIds.includes(listingId);
  const isFavoriteLoading = mutatingFavoriteIds.includes(listingId);
  const isCompared = comparisonIds.includes(listingId);

  const handleFavorite = async () => {
    if (!vehicle) return;
    if (!isAuthenticated) {
      toast({
        title: 'ابتدا وارد حساب شوید',
        description: 'برای ذخیره آگهی باید وارد حساب کاربری شوید.',
      });
      navigateTo('login');
      return;
    }
    try {
      const saved = await toggleListingFavorite(vehicle);
      toast({
        title: saved ? 'آگهی ذخیره شد' : 'از علاقه‌مندی‌ها حذف شد',
      });
    } catch (error) {
      toast({
        title: 'تغییر علاقه‌مندی انجام نشد',
        description: error instanceof Error ? error.message : 'دوباره تلاش کنید.',
        variant: 'destructive',
      });
    }
  };

  const handleComparison = () => {
    if (isCompared) {
      navigateTo('comparison');
      return;
    }
    const result = toggleComparison(listingId);
    if (result === 'limit') {
      toast({
        title: 'ظرفیت مقایسه تکمیل است',
        description: `حداکثر ${toPersianNumber(MAX_COMPARISON_ITEMS)} خودرو قابل مقایسه است.`,
        variant: 'destructive',
      });
      return;
    }
    toast({ title: 'خودرو به مقایسه اضافه شد' });
    navigateTo('comparison');
  };

  if (!Number.isInteger(listingId) || listingId <= 0) {
    return (
      <div className="min-h-[60vh] flex flex-col items-center justify-center gap-3 px-4 text-center">
        <RefreshCw className="size-12 text-destructive/50" />
        <h1 className="text-lg font-bold">شناسه آگهی معتبر نیست</h1>
        <p className="text-sm text-muted-foreground">آگهی را از صفحه خرید انتخاب کنید.</p>
        <Button onClick={() => navigateTo('buy')}>بازگشت به خرید خودرو</Button>
      </div>
    );
  }

  if (isLoading) {
    return (
      <div className="min-h-[60vh] flex flex-col items-center justify-center gap-3">
        <Loader2 className="size-10 animate-spin text-gold-dark" />
        <p className="text-sm text-muted-foreground">در حال دریافت جزئیات آگهی...</p>
      </div>
    );
  }

  if (!vehicle) {
    return (
      <div className="min-h-[60vh] flex flex-col items-center justify-center gap-3 px-4 text-center">
        <RefreshCw className="size-12 text-destructive/50" />
        <h1 className="text-lg font-bold">آگهی قابل نمایش نیست</h1>
        <p className="text-sm text-muted-foreground">{loadError}</p>
        <div className="flex gap-2">
          <Button onClick={() => navigateTo('buy')}>بازگشت به خرید خودرو</Button>
          {listingId > 0 && <Button variant="outline" onClick={() => setReloadVersion((value) => value + 1)}>تلاش دوباره</Button>}
        </div>
      </div>
    );
  }


  const title = vehicle.custom_title || `${vehicle.brand_name} ${vehicle.model_name}`;
  const phone = vehicle.contact_preference === 'chat' ? '' : vehicle.contact_number?.trim();
  const canMessage = vehicle.contact_preference !== 'phone' && vehicle.owner !== currentUser?.id;
  const managesListing = currentUser?.id === vehicle.owner || (
    Boolean(currentUser?.businessAccess?.can_manage_listings) && currentUser?.businessAccess?.slug === vehicle.business_slug
  );
  const technical = [
    ['سال تولید', toPersianNumber(vehicle.production_year)],
    ['کارکرد', formatMileage(vehicle.mileage)],
    ['حجم موتور', vehicle.engine_description],
    ['گیربکس', vehicleSpecLabel('transmission', vehicle.transmission, vehicle.transmission_label)],
    ['نوع سوخت', vehicleSpecLabel('fuel_type', vehicle.fuel_type, vehicle.fuel_type_label)],
    ['کلاس بدنه', vehicle.body_type],
    ['انتقال قدرت', vehicleSpecLabel('drivetrain', vehicle.drivetrain, vehicle.drivetrain_label)],
    ['رنگ بدنه', vehicle.color],
    ['وضعیت خودرو', vehicle.condition_label],
    ['نوع پلاک', [vehicle.plate_type_label, vehicle.free_zone].filter(Boolean).join(' · ')],
    ['امکان معاوضه', vehicle.trade_possible ? 'دارد' : 'ندارد'],
    ['بیمه', vehicle.insurance_months == null ? '' : `${toPersianNumber(vehicle.insurance_months)} ماه`],
    ['مالکیت', vehicle.ownership_status_label],
    ['بازدید', toPersianNumber(vehicle.view_count)],
    ['تاریخ انتشار', new Date(vehicle.published_at || vehicle.created_at).toLocaleDateString('fa-IR', { timeZone: 'Asia/Tehran' })],
  ];
  const condition = [['بدنه', vehicle.body_condition_label], ['شاسی', vehicle.chassis_condition_label], ['موتور', vehicle.engine_condition_label]];
  const showImage = (index: number) => { setActiveImage(index); setGalleryOpen(true); };
  const shiftImage = (step: number) => setActiveImage(index => (index + step + images.length) % images.length);
  async function shareVehicle() {
    try {
      if (navigator.share) await navigator.share({ title, url: window.location.href });
      else {
        await navigator.clipboard.writeText(window.location.href);
        toast({ title: 'لینک آگهی کپی شد' });
      }
    } catch (error) {
      if (error instanceof Error && error.name === 'AbortError') return;
      toast({ title: 'اشتراک‌گذاری انجام نشد', variant: 'destructive' });
    }
  }

  return (
    <section dir="rtl" className="min-h-screen bg-[#F7F5F0] text-[#382D27]">
      <div className="mx-auto max-w-[1380px] space-y-5 px-4 py-5 sm:px-6 lg:px-8 lg:py-7">
        <div className="flex items-center gap-2 text-xs text-[#8B8077]"><button onClick={() => navigateTo('home')} className="hover:text-[#AA7650]">خانه</button><ChevronLeft className="size-3" /><button onClick={() => navigateTo('buy')} className="hover:text-[#AA7650]">خرید خودرو</button><ChevronLeft className="size-3" /><span className="truncate text-[#47372E]">{vehicle.brand_name} {vehicle.model_name}</span></div>

        <header className={`${surface} flex flex-col gap-3 px-5 py-4 sm:px-7 md:flex-row-reverse md:items-center md:justify-between`}>
          <div>
            <p className="mb-1 text-[11px] font-semibold text-[#AA7650]">جزئیات آگهی خودرو</p>
            <h1 className="text-2xl font-black leading-tight sm:text-[29px]">{title}</h1>
            <p className="mt-1 flex flex-wrap items-center gap-2 text-sm text-[#766B62]">
              <bdi>{vehicle.trim_name || 'تیپ پایه'}</bdi><span aria-hidden="true">·</span>
              <span>مدل {toPersianNumber(vehicle.production_year)}</span>
              {vehicle.city && <span className="flex items-center gap-1"><MapPin className="size-3.5" aria-hidden="true" />{vehicle.city}</span>}
            </p>
          </div>
          <SellerIdentity vehicle={vehicle} className="hidden text-right md:flex" />
        </header>

        <section aria-label="تصاویر خودرو" className="grid min-w-0 grid-cols-1 gap-[6px] md:h-[460px] md:grid-cols-[minmax(0,1.85fr)_minmax(0,1fr)] md:gap-2.5 lg:h-[500px]">
          <button type="button" disabled={!images.length} onClick={() => showImage(activeImage)} className="group relative h-[260px] min-h-0 overflow-hidden rounded-[20px] bg-[#E9E4DE] text-right md:h-auto" aria-label="مشاهده تصویر اصلی در گالری">
            {images[activeImage] ? <OptimizedImage src={images[activeImage]} alt={`${vehicle.brand_name} ${vehicle.model_name} - تصویر ${toPersianNumber(activeImage + 1)}`} fill priority sizes="(min-width: 1024px) 850px, (min-width: 768px) 65vw, 100vw" className="object-contain md:object-cover motion-safe:md:transition-transform md:duration-500 motion-safe:md:group-hover:scale-[1.025]" /> : <span className="flex h-full items-center justify-center text-sm text-[#877B71]">تصویری برای این آگهی ثبت نشده است</span>}
            {images.length > 0 && <span className="absolute bottom-3 right-3 hidden rounded-full bg-[#30231C]/75 px-3 py-1.5 text-xs text-white backdrop-blur-sm md:block"><Maximize2 className="ml-1 inline size-3.5" />مشاهده بزرگ</span>}
            <span className="absolute right-3 top-3 flex flex-wrap gap-1.5">
              {vehicle.is_instant_sale && <Badge className="bg-destructive text-white">فروش فوری</Badge>}
              {vehicle.is_special_sale && <Badge className="bg-gold text-white">فروش ویژه</Badge>}
              {vehicle.is_inspected && <Badge className="bg-success text-white">بازرسی‌شده</Badge>}
            </span>
          </button>
          {images.length > 0 && <div dir="rtl" className="flex min-w-0 gap-[6px] overflow-x-auto pb-1 touch-pan-x scrollbar-hide md:hidden" aria-label="تصاویر بندانگشتی خودرو">
            {images.map((image, index) => <button key={`${image}-${index}`} type="button" onClick={() => setActiveImage(index)} aria-label={`نمایش تصویر ${toPersianNumber(index + 1)}`} aria-pressed={activeImage === index} className={`relative size-[60px] shrink-0 overflow-hidden rounded-[10px] border bg-[#E9E4DE] ${activeImage === index ? 'border-[#AA7650]' : 'border-transparent'}`}><OptimizedImage src={image} alt="" fill sizes="60px" className="object-cover" /></button>)}
            <button type="button" onClick={() => showImage(activeImage)} aria-label={`مشاهده همه ${toPersianNumber(images.length)} تصویر`} className="flex size-[60px] shrink-0 flex-col items-center justify-center gap-0.5 rounded-[10px] border border-[#D8C7B5] bg-[#F7F2EC] text-[#70472F]"><ImageIcon className="size-5" /><span className="text-[11px] font-bold">{toPersianNumber(images.length)}</span></button>
          </div>}
          <div className="hidden min-h-0 grid-cols-1 grid-rows-2 gap-2.5 md:grid">
            {[images.length >= 4 ? 2 : 1, images.length >= 4 ? 3 : 2].map((index, position) => <button key={position} type="button" disabled={!images.length} onClick={() => showImage(Math.min(index, images.length - 1))} className="group relative min-h-0 overflow-hidden rounded-[18px] bg-[#E9E4DE] text-right" aria-label={position === 1 ? 'مشاهده همه تصاویر' : `مشاهده تصویر ${toPersianNumber(index + 1)}`}>
              {images[index] ? <OptimizedImage src={images[index]} alt={`${vehicle.brand_name} ${vehicle.model_name} - تصویر ${toPersianNumber(index + 1)}`} fill sizes="(min-width: 640px) 420px, 50vw" className="object-cover motion-safe:transition-transform duration-500 motion-safe:group-hover:scale-[1.03]" /> : <span className="flex h-full items-center justify-center text-xs text-[#877B71]">تصویر دیگری ثبت نشده است</span>}
              {position === 1 && images.length > 0 && <span className="absolute bottom-3 left-3 right-3 rounded-xl bg-[#2E211A]/85 px-3 py-2.5 text-center text-xs font-bold text-white backdrop-blur-sm">مشاهده همه تصاویر ({toPersianNumber(images.length)})</span>}
            </button>)}
          </div>
        </section>

        <section aria-label="قیمت و ارتباط با فروشنده" className={`${surface} grid grid-cols-1 items-center gap-4 px-5 py-4 md:grid-cols-[minmax(0,1fr)_auto] lg:px-6`}>
          <div className="min-w-0"><p className="text-[11px] text-[#8B8077]">قیمت خودرو</p><strong dir="rtl" className="mt-1 block whitespace-nowrap text-xl font-black text-[#493126] sm:text-[25px]">{listingPrice(vehicle)}</strong>{vehicle.original_price != null && vehicle.price != null && vehicle.original_price > vehicle.price && <span className="text-xs text-[#94877C] line-through">{formatPrice(vehicle.original_price)}</span>}</div>
          <div className="flex min-w-0 flex-wrap items-center gap-2 md:justify-end">
            {phone && <Button asChild className="h-10 flex-1 rounded-xl bg-[#70472F] px-4 text-white hover:bg-[#5E3925] sm:flex-none">
              <a href={`tel:${phone}`} onClick={() => void recordContact(vehicle.id)}><Phone className="size-4" />تماس با فروشنده</a>
            </Button>}
            {canMessage && <Button type="button" onClick={openMessages} aria-label="پیام به صاحب آگهی" variant="outline" className="h-10 flex-1 rounded-xl border-[#C9A789] px-4 text-[#70472F] hover:bg-[#F8F1E9] sm:flex-none"><MessageSquare className="size-4" />ارسال پیام</Button>}
            <Button type="button" onClick={() => void handleFavorite()} disabled={isFavoriteLoading} aria-label="علاقه‌مندی" aria-pressed={isFavorite} variant="outline" size="icon" className={iconButton}>
              {isFavoriteLoading ? <Loader2 className="size-4 animate-spin motion-reduce:animate-none" /> : <Heart className={isFavorite ? 'fill-[#AA7650] text-[#AA7650]' : undefined} />}
            </Button>
            <Button type="button" onClick={() => void shareVehicle()} aria-label="اشتراک‌گذاری" variant="outline" size="icon" className={iconButton}><Share2 /></Button>
            <Button type="button" onClick={handleComparison} aria-label={isCompared ? 'مشاهده مقایسه' : 'مقایسه خودرو'} variant="outline" size="icon" className={iconButton}><GitCompareArrows /></Button>
          </div>
          <SellerIdentity vehicle={vehicle} className="flex border-t border-[#E9E2D8] pt-2 text-right md:hidden" />
        </section>

        {(vehicle.video || vehicle.video2) && <section className={`${surface} p-4 sm:p-6`}><h2 className="mb-4 font-bold">ویدیوهای خودرو</h2><div className="grid gap-4 sm:grid-cols-2">{[vehicle.video, vehicle.video2].filter(Boolean).map((url, index) => <video key={url} src={resolveMediaUrl(url) || undefined} controls preload="none" aria-label={`ویدیوی ${index + 1} خودرو`} className="w-full rounded-xl" />)}</div></section>}
        <div className="!mt-3 grid gap-5 lg:grid-cols-[minmax(0,1fr)_320px]">
          <section aria-label="مشخصات و امکانات خودرو" className={`${surface} min-w-0 p-4 sm:p-6`}>
            <div className="mb-4"><p className="text-[11px] font-semibold text-[#AA7650]">اطلاعات خودرو</p><h2 className="mt-1 text-lg font-black">جزئیات و مشخصات</h2></div>
            <Tabs defaultValue="technical" dir="rtl">
              <TabsList className="mb-3 flex h-auto w-full justify-start gap-1 overflow-x-auto border-b border-[#E9E2D8] bg-transparent p-0 scrollbar-hide">
                {[['technical', 'مشخصات فنی'], ['features', 'امکانات و تجهیزات'], ['safety', 'ایمنی'], ['dimensions', 'ابعاد و وزن']].map(([value, title]) => <TabsTrigger key={value} value={value} className="h-11 flex-none rounded-none border-0 border-b-2 border-transparent px-3 text-xs text-[#786A60] shadow-none data-[state=active]:border-[#B6835E] data-[state=active]:bg-transparent data-[state=active]:text-[#513928] data-[state=active]:shadow-none sm:text-sm">{title}</TabsTrigger>)}
              </TabsList>
              <TabsContent value="technical"><dl className="grid sm:grid-cols-2 sm:gap-x-8">{technical.map(([label, value], index) => <div key={label} className="flex items-center justify-between gap-3 border-b border-[#EEE9E3] py-2 text-sm"><dt className={index < 2 ? "font-semibold text-[#513928]" : "text-[#81766C]"}>{label}</dt><dd className={index < 2 ? "text-left font-black text-[#493126]" : "text-left font-semibold"}>{value || 'ثبت نشده'}</dd></div>)}</dl></TabsContent>
              <TabsContent value="features"><p className="py-6 text-sm text-[#81766C]">امکاناتی برای این آگهی ثبت نشده است.</p></TabsContent>
              <TabsContent value="safety">
                <h3 className="mb-2 mt-3 text-sm font-bold">وضعیت خودرو</h3>
                <dl className="grid gap-x-8 sm:grid-cols-2">{condition.map(([label, value]) => (
                  <div key={label} className="flex justify-between gap-3 border-b border-[#EEE9E3] py-2 text-sm">
                    <dt className="text-[#81766C]">{label}</dt><dd>{value || 'ثبت نشده'}</dd>
                  </div>
                ))}</dl>
              </TabsContent>
              <TabsContent value="dimensions"><p className="py-6 text-sm text-[#81766C]">ابعاد و وزن برای این آگهی ثبت نشده است.</p></TabsContent>
            </Tabs>
            <Accordion type="single" collapsible className="mt-5 border-t border-[#E9E2D8]"><AccordionItem value="description" className="border-0"><AccordionTrigger className="py-4 text-sm font-bold text-[#513928] hover:no-underline">توضیحات فروشنده</AccordionTrigger><AccordionContent className="whitespace-pre-wrap text-sm leading-8 text-[#71665D]">{vehicle.description || 'توضیحی ثبت نشده است.'}</AccordionContent></AccordionItem></Accordion>
          </section>
          <aside className={`${surface} h-fit space-y-4 p-4 sm:p-5`}>
            {managesListing ? (
              <p className="text-sm text-muted-foreground">درخواست‌های بازدید این آگهی در پنل فروشنده نمایش داده می‌شود.</p>
            ) : (
              <VisitRequestSection
                listingId={vehicle.id}
                vehicleBrand={vehicle.brand_name}
                vehicleModel={vehicle.model_name}
                sellerName={vehicle.business_name || vehicle.owner_name}
                city={vehicle.city}
              />
            )}
          </aside>
        </div>

        <section aria-labelledby="similar-title" className="pt-3">
          <div className="mb-4 flex items-end justify-between gap-3">
            <div>
              <p className="text-[11px] font-semibold text-[#AA7650]">پیشنهادهای بیشتر</p>
              <h2 id="similar-title" className="mt-1 text-xl font-black">خودروهای مشابه</h2>
            </div>
            <div className="flex items-center gap-1">
              {similarVehicles.length > 1 && (
                <>
                  <button type="button" onClick={() => similarCarousel?.scrollPrev(reducedMotion())} aria-label="قبلی" className="flex size-9 items-center justify-center rounded-full border border-[#DED4C8]"><ArrowRight className="size-4" /></button>
                  <button type="button" onClick={() => similarCarousel?.scrollNext(reducedMotion())} aria-label="بعدی" className="flex size-9 items-center justify-center rounded-full border border-[#DED4C8]"><ArrowLeft className="size-4" /></button>
                </>
              )}
              <button type="button" onClick={() => navigateTo('buy')} className="mr-2 text-xs font-bold text-[#8F6040] hover:underline">مشاهده همه</button>
            </div>
          </div>
          {similarVehicles.length > 0 ? (
            <div ref={similarRef} className="overflow-hidden py-3" dir="rtl">
              <div className="flex touch-pan-y gap-4">
                {similarVehicles.map((item) => (
                  <div key={item.id} className="min-w-0 shrink-0 basis-[calc((100%_-_8px)/1.5)] md:basis-[calc((100%_-_32px)/3)] lg:basis-[calc((100%_-_48px)/4)]">
                    <PublicListingCard listing={item} homeVariant="latest" />
                  </div>
                ))}
              </div>
            </div>
          ) : (
            <p role="status" className={`${surface} px-5 py-4 text-sm text-[#82776D]`}>
              {similarStatus === 'loading' && 'در حال دریافت خودروهای مشابه…'}
              {similarStatus === 'unavailable' && 'دریافت خودروهای مشابه ممکن نشد.'}
              {similarStatus === 'ready' && 'فعلاً آگهی دیگری با همین برند یا نوع بدنه ثبت نشده است.'}
            </p>
          )}
        </section>
      </div>


      <footer className="bg-[#38261D] px-4 py-5 text-[#F7F1EA] sm:px-6 lg:px-8">
        <div className="mx-auto flex max-w-[1316px] flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <button type="button" onClick={() => navigateTo('home')} className="flex items-center gap-2 text-sm font-bold">
            <BrandLogo className="w-[68px]" alt="" />{settings?.site_name || 'آزاد گذر'}
          </button>
          <nav aria-label="پیوندهای ضروری" className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-[#E3D7CB]">
            <button type="button" onClick={() => navigateTo('home')}>خانه</button>
            <button type="button" onClick={() => navigateTo('buy')}>خرید خودرو</button>
            <button type="button" onClick={() => navigateTo('terms')}>قوانین</button>
            <button type="button" onClick={() => navigateTo('contact')}>تماس با ما</button>
          </nav>
          {settings?.support_phone && <a href={`tel:${settings.support_phone}`} dir="ltr" className="self-start text-sm font-semibold text-[#E9C49E] sm:self-auto">{toPersianNumber(settings.support_phone)}</a>}
        </div>
      </footer>

      {(phone || canMessage) && <div className="fixed inset-x-0 bottom-0 z-40 border-t border-[#E7DBCE] bg-[#FFFEFC]/95 px-3 pt-3 pb-[max(.75rem,env(safe-area-inset-bottom))] backdrop-blur-lg md:hidden">
        {phone ? <Button asChild className="h-12 w-full rounded-xl bg-[#70472F] text-white hover:bg-[#5E3925]">
          <a href={`tel:${phone}`} onClick={() => void recordContact(vehicle.id)}><Phone className="size-4" />تماس با فروشنده</a>
        </Button> : <Button type="button" onClick={openMessages} className="h-12 w-full rounded-xl bg-[#70472F] text-white hover:bg-[#5E3925]"><MessageSquare className="size-4" />ارسال پیام به فروشنده</Button>}
      </div>}

      <Dialog open={galleryOpen} onOpenChange={setGalleryOpen}>
        <DialogContent dir="rtl" showCloseButton={false} aria-describedby={undefined}
          className="z-[100] h-[100dvh] max-h-[100dvh] max-w-none grid-rows-[minmax(0,1fr)_auto_auto] gap-2 overflow-hidden rounded-none border-0 bg-[#1A1512]/95 p-3 sm:max-w-none sm:p-6"
          onKeyDown={(event) => {
            if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
            event.preventDefault();
            shiftImage(event.key === 'ArrowLeft' ? 1 : -1);
          }}>
          <DialogTitle className="sr-only">گالری کامل تصاویر خودرو</DialogTitle>
          <DialogClose asChild><Button type="button" size="icon" variant="outline" aria-label="بستن گالری" className="absolute right-4 top-4 z-10 rounded-full bg-white text-[#382D27]"><X /></Button></DialogClose>
          <div className="relative mx-auto w-full max-w-[1200px]">
            {images[activeImage] && <OptimizedImage src={images[activeImage]} alt={`${title}، تصویر ${toPersianNumber(activeImage + 1)}`} fill sizes="100vw" className="object-contain" />}
            {images.length > 1 && <>
              <Button type="button" size="icon" variant="outline" aria-label="تصویر قبلی" onClick={() => shiftImage(-1)} className="absolute right-2 top-1/2 -translate-y-1/2 rounded-full bg-white"><ChevronRight /></Button>
              <Button type="button" size="icon" variant="outline" aria-label="تصویر بعدی" onClick={() => shiftImage(1)} className="absolute left-2 top-1/2 -translate-y-1/2 rounded-full bg-white"><ChevronLeft /></Button>
            </>}
          </div>
          <div className="mx-auto flex w-fit max-w-full gap-2 overflow-x-auto">
            {images.map((image, index) => <button key={`${image}-${index}`} type="button" onClick={() => setActiveImage(index)}
              aria-label={`تصویر ${toPersianNumber(index + 1)}`} aria-pressed={activeImage === index}
              className={`relative aspect-[4/3] w-16 shrink-0 overflow-hidden rounded-lg border-2 ${activeImage === index ? 'border-[#C8A06A]' : 'border-transparent'}`}>
              <OptimizedImage src={image} alt="" fill sizes="64px" className="object-cover" />
            </button>)}
          </div>
          <p aria-live="polite" className="text-center text-xs text-white">{toPersianNumber(activeImage + 1)} از {toPersianNumber(images.length)}</p>
        </DialogContent>
      </Dialog>

      <Dialog open={messagesOpen} onOpenChange={setMessagesOpen}>
        <DialogContent className="max-h-[90vh] max-w-4xl overflow-y-auto" dir="rtl">
          <DialogHeader><DialogTitle>پیام درباره {title}</DialogTitle><DialogDescription>گفت‌وگو با صاحب آگهی</DialogDescription></DialogHeader>
          {messagesOpen && <ListingConversationsPanel listingId={vehicle.id} />}
        </DialogContent>
      </Dialog>
    </section>
  );
}
