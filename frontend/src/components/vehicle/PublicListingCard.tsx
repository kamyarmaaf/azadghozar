'use client';

import { GitCompareArrows, Heart, Loader2 } from 'lucide-react';
import { useClock } from '@/hooks/use-clock';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { OptimizedImage } from '@/components/ui/optimized-image';
import { toast } from '@/hooks/use-toast';
import {
  listingImageUrl,
  type PublicListingSummary,
  type VehicleListing,
} from '@/lib/listing-api';
import { formatMileage, formatPrice, toPersianNumber } from '@/lib/utils';
import { useAuth } from '@/stores/auth';
import { MAX_COMPARISON_ITEMS, useComparison } from '@/stores/comparison';
import { useFavorites } from '@/stores/favorites';
import { useNavigation } from '@/stores/navigation';

interface PublicListingCardProps {
  listing: VehicleListing | PublicListingSummary;
  emphasis?: 'instant' | 'special' | 'default';
  compact?: boolean;
  homeVariant?: 'instant' | 'latest';
}

export function PublicListingCard({
  listing,
  emphasis = 'default',
  compact = false,
  homeVariant,
}: PublicListingCardProps) {
  const navigateTo = useNavigation((state) => state.navigateTo);
  const isAuthenticated = useAuth((state) => state.isAuthenticated);
  const favoriteIds = useFavorites((state) => state.favoriteIds);
  const mutatingIds = useFavorites((state) => state.mutatingIds);
  const toggleFavorite = useFavorites((state) => state.toggleFavorite);
  const comparisonIds = useComparison((state) => state.selectedIds);
  const toggleComparison = useComparison((state) => state.toggle);
  const isFavorite = favoriteIds.includes(listing.id);
  const isMutating = mutatingIds.includes(listing.id);
  const isCompared = comparisonIds.includes(listing.id);

  const handleFavorite = async () => {
    if (!isAuthenticated) {
      toast({
        title: 'ابتدا وارد حساب شوید',
        description: 'برای ذخیره آگهی باید وارد حساب کاربری شوید.',
      });
      navigateTo('login');
      return;
    }
    try {
      const saved = await toggleFavorite(listing);
      toast({ title: saved ? 'آگهی ذخیره شد' : 'از علاقه‌مندی‌ها حذف شد' });
    } catch (error) {
      toast({
        title: 'ذخیره آگهی انجام نشد',
        description: error instanceof Error ? error.message : 'دوباره تلاش کنید.',
        variant: 'destructive',
      });
    }
  };

  const handleComparison = () => {
    const result = toggleComparison(listing.id);
    if (result === 'limit') {
      toast({
        title: 'ظرفیت مقایسه تکمیل است',
        description: `حداکثر ${toPersianNumber(MAX_COMPARISON_ITEMS)} خودرو قابل مقایسه است.`,
        variant: 'destructive',
      });
      return;
    }
    toast({ title: result === 'added' ? 'به مقایسه اضافه شد' : 'از مقایسه حذف شد' });
  };

  const now = useClock();
  const isPinned = listing.pinned_until && new Date(listing.pinned_until).getTime() > now;
  const badge = emphasis === 'instant'
    ? 'فروش فوری'
    : emphasis === 'special'
      ? 'فروش ویژه'
      : listing.is_instant_sale
        ? 'فروش فوری'
        : listing.is_special_sale
          ? 'فروش ویژه'
          : '';

  const discount = listing.original_price && listing.price !== null && listing.original_price > listing.price ? Math.round((1 - listing.price / listing.original_price) * 100) : 0;
  if (homeVariant) {
    const title = `${listing.brand_name} ${listing.model_name}`;
    const details = [listing.trim_name, toPersianNumber(listing.production_year)].filter(Boolean).join(' • ');
    const price = listing.price === null ? 'قیمت توافقی' : formatPrice(listing.price);
    return (
      <article dir="rtl" className="group relative isolate aspect-[4/5] min-h-[310px] min-w-0 overflow-hidden rounded-[20px] bg-[#183B56] text-right text-white shadow-[0_10px_24px_rgba(13,35,52,0.16)] transition-[transform,box-shadow] duration-300 hover:-translate-y-0.5 hover:shadow-[0_15px_30px_rgba(13,35,52,0.22)] motion-reduce:transform-none motion-reduce:transition-none">
        <OptimizedImage src={listingImageUrl(listing)} alt={title} fill
          sizes="(max-width: 519px) 82vw, (max-width: 1023px) 48vw, 25vw"
          className="bg-[#F7F5F0] object-cover transition-transform duration-500 group-hover:scale-[1.025] motion-reduce:transform-none motion-reduce:transition-none" />
        <div aria-hidden="true" className="pointer-events-none absolute inset-0 bg-[linear-gradient(to_bottom,transparent_50%,rgba(7,24,39,0.1)_58%,rgba(7,24,39,0.38)_68%,rgba(7,24,39,0.72)_80%,rgba(7,24,39,0.94)_100%)]" />
        <button type="button" aria-label={isFavorite ? `حذف ${title} از علاقه‌مندی‌ها` : `افزودن ${title} به علاقه‌مندی‌ها`} aria-pressed={isFavorite}
          onClick={() => void handleFavorite()} disabled={isMutating}
          className="absolute right-3 top-3 z-20 grid size-10 place-items-center rounded-full bg-white text-[#183B56] shadow-md transition-colors hover:bg-[#F7F5F0] disabled:opacity-60">
          {isMutating ? <Loader2 className="size-4 animate-spin motion-reduce:animate-none" /> : <Heart className={`size-[19px] ${isFavorite ? 'fill-current' : ''}`} strokeWidth={1.8} />}
        </button>
        {discount > 0 && <span className="pointer-events-none absolute left-3 top-3 z-10 rounded-lg bg-[#183B56]/90 px-2 py-1 text-[10px] font-bold text-white shadow-sm">
          {toPersianNumber(discount)}٪ تخفیف
        </span>}
        <button type="button" aria-label={isCompared ? `حذف ${title} از مقایسه` : `افزودن ${title} به مقایسه`} aria-pressed={isCompared}
          onClick={handleComparison}
          className={`absolute left-3 z-20 grid size-10 place-items-center rounded-full shadow-md ${discount > 0 ? 'top-11' : 'top-3'} ${isCompared ? 'bg-[#183B56] text-white' : 'bg-white text-[#183B56]'}`}>
          <GitCompareArrows className="size-4" />
        </button>
        <div className="pointer-events-none absolute inset-x-0 bottom-0 z-10 min-w-0 p-3 sm:p-5">
          <h3 className="line-clamp-2 text-base font-bold leading-7 sm:text-lg">{title}</h3>
          <p className="truncate text-xs font-medium leading-5 text-white/90" title={details}>{details}</p>
          <div className="mt-4 flex flex-wrap items-end justify-between gap-x-2 gap-y-2 pt-3">
            <div className="min-w-0">
              {discount > 0 && <del className="block text-[10px] text-white/70">{formatPrice(listing.original_price!)}</del>}
              <p className="text-[10px] font-medium text-[#F5D7A8]">قیمت</p>
              <p className="text-[13px] font-extrabold leading-6">{price}</p>
            </div>
            <span aria-hidden="true" className="flex h-10 shrink-0 items-center rounded-xl bg-white px-3 text-xs font-bold text-[#183B56] shadow-sm">مشاهده</span>
          </div>
        </div>
        <button type="button" aria-label={`مشاهده آگهی ${title}`}
          onClick={() => navigateTo('vehicle-details', { vehicleId: listing.id })}
          className="absolute inset-0 z-10 rounded-[20px] focus-visible:outline-2 focus-visible:-outline-offset-4 focus-visible:outline-white" />
      </article>
    );
  }
  return (
    <Card className="py-0 overflow-hidden hover-lift group h-full">
      <div className={`relative overflow-hidden bg-muted ${compact ? 'h-48' : 'aspect-[16/10]'}`}>
        <OptimizedImage
          src={listingImageUrl(listing)}
          alt={`${listing.brand_name} ${listing.model_name}`}
          width={640}
          height={400}
          sizes="(max-width: 640px) 100vw, (max-width: 1024px) 50vw, 33vw"
          className="w-full h-full object-cover cursor-pointer group-hover:scale-105 transition-transform duration-500"
          onClick={() => navigateTo('vehicle-details', { vehicleId: listing.id })}
        />
        <div className="absolute top-3 right-3 flex flex-col gap-1.5">
          {badge && (
            <Badge className={emphasis === 'instant' || listing.is_instant_sale ? 'bg-destructive text-white' : 'bg-gold text-white'}>
              {badge}
            </Badge>
          )}
          {isPinned && <Badge className="bg-[#183B56] text-white">پین‌شده</Badge>}
          {listing.is_inspected && <Badge className="bg-success text-white">کارشناسی شده</Badge>}
        </div>
        {discount > 0 && <span className="absolute top-3 right-3 rounded-full bg-white/95 px-3 py-1 text-xs text-brand">{toPersianNumber(discount)}٪ تخفیف</span>}
        <button
          type="button"
          aria-label={isFavorite ? 'حذف از علاقه‌مندی‌ها' : 'افزودن به علاقه‌مندی‌ها'}
          disabled={isMutating}
          onClick={() => void handleFavorite()}
          className="absolute top-3 left-3 p-2 rounded-full bg-white/90 hover:bg-white transition-colors shadow-sm disabled:opacity-60"
        >
          {isMutating ? (
            <Loader2 className="size-4 animate-spin" />
          ) : (
            <Heart className={`size-4 ${isFavorite ? 'fill-destructive text-destructive' : 'text-foreground'}`} />
          )}
        </button>
        <button
          type="button"
          aria-label={isCompared ? 'حذف از مقایسه' : 'افزودن به مقایسه'}
          onClick={handleComparison}
          className={`absolute top-14 left-3 p-2 rounded-full transition-colors shadow-sm ${
            isCompared
              ? 'bg-brand text-white'
              : 'bg-white/90 hover:bg-white text-foreground'
          }`}
        >
          <GitCompareArrows className="size-4" />
        </button>
      </div>
      <div className="p-4 space-y-3">
        <div>
          <h3 className="font-bold text-sm line-clamp-1">
            {listing.brand_name} {listing.model_name}
          </h3>
          <p className="text-xs text-muted-foreground mt-0.5">
            {listing.trim_name || 'تیپ پایه'} · {toPersianNumber(listing.production_year)}
          </p>
        </div>
        <div className="flex items-center gap-3 text-xs text-muted-foreground flex-wrap">
          <span>{listing.plate_type_label}</span>
          <span>{formatMileage(listing.mileage)}</span>
          <span>{listing.city}</span>
        </div>
        <div className="flex items-center justify-between pt-2 border-t gap-2">
          <div>
            <p className="text-xs text-muted-foreground">قیمت</p>
            {discount > 0 && <del className="text-xs text-muted-foreground">{formatPrice(listing.original_price!)}</del>}
            <p className="font-bold text-sm text-brand">
              {listing.price === null ? 'تماس بگیرید' : formatPrice(listing.price)}
            </p>
          </div>
          <Button
            size="sm"
            variant="outline"
            onClick={() => navigateTo('vehicle-details', { vehicleId: listing.id })}
          >
            جزئیات
          </Button>
        </div>
      </div>
    </Card>
  );
}
