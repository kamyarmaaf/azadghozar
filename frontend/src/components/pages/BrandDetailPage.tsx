'use client';
import { useFavoriteStatuses } from '@/hooks/use-favorite-page';
import { useInputsChanged } from '@/hooks/use-inputs-changed';
import { useEffect, useState } from 'react';
import { ArrowLeft, Car, Loader2, MapPin } from 'lucide-react';
import { PublicListingCard } from '@/components/vehicle/PublicListingCard';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { ApiError } from '@/lib/api';
import {
  fetchCatalogBrand,
  fetchCatalogModels,
  type CatalogBrand,
  type CatalogModelPage,
} from '@/lib/catalog-api';
import { fetchVehicleListings, type PublicListingSummary } from '@/lib/listing-api';
import { toPersianNumber } from '@/lib/utils';
import { useNavigation } from '@/stores/navigation';

function displayName(brand: CatalogBrand): string {
  return brand.name_fa.trim() || brand.name;
}

function BrandModels({ brand }: { brand: CatalogBrand }) {
  const navigateTo = useNavigation(state => state.navigateTo);
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(1);
  const [retry, setRetry] = useState(0);
  const [data, setData] = useState<CatalogModelPage | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const title = displayName(brand);

  if (useInputsChanged([brand.slug, query, page, retry])) {
    setData(null);
    setLoading(true);
    setError('');
  }
  useEffect(() => {
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      void fetchCatalogModels(brand.slug, { page, query, signal: controller.signal })
        .then(result => { if (!controller.signal.aborted) setData(result); })
        .catch(reason => {
          if (controller.signal.aborted) return;
          if (reason instanceof ApiError && reason.status === 404 && page > 1) setPage(1);
          else setError(reason instanceof Error ? reason.message : 'دریافت مدل‌های برند انجام نشد.');
        })
        .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    }, query.trim() ? 300 : 0);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [brand.slug, query, page, retry]);

  return <section aria-label={`مدل‌های ${title}`} className="mb-9 space-y-4">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <h2 className="text-lg font-bold">مدل‌های {title}</h2>
      {data && <span className="text-sm text-muted-foreground">{toPersianNumber(data.count)} مدل</span>}
    </div>
    <Input aria-label="جست‌وجو در مدل‌های برند" placeholder="نام مدل را جست‌وجو کنید" maxLength={100} value={query} className="max-w-sm" onChange={event => { setQuery(event.target.value); setPage(1); }} />
    {error && <div role="alert" className="flex flex-wrap items-center gap-3 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700"><span>{error}</span><Button type="button" variant="outline" size="sm" onClick={() => setRetry(value => value + 1)}>تلاش دوباره برای دریافت مدل‌ها</Button></div>}
    {loading && <p role="status" className="text-sm text-muted-foreground">در حال دریافت مدل‌ها…</p>}
    {!loading && !error && data && (data.results.length === 0 ? <Card className="p-6 text-center text-sm text-muted-foreground">
      <p>{query.trim() ? 'مدلی با این جست‌وجو پیدا نشد.' : 'هنوز مدلی در کاتالوگ این برند ثبت نشده است.'}</p>
      {query && <Button type="button" variant="ghost" size="sm" className="mt-3" onClick={() => { setQuery(''); setPage(1); }}>پاک‌کردن جست‌وجو</Button>}
    </Card> : <div className="flex flex-wrap gap-2">
      {data.results.map(model => <Button type="button" key={model.id} variant="outline" className="h-auto min-h-9 max-w-full whitespace-normal text-start" onClick={() => navigateTo('buy', { brands: [title], search: model.name_fa || model.name })}>
        <span className="min-w-0 break-words">{model.name_fa || model.name}</span>
        {model.body_type && <span className="text-xs text-muted-foreground">({model.body_type})</span>}
      </Button>)}
    </div>)}
    {(page > 1 || (data?.next || data?.previous)) && <nav aria-label="صفحه‌بندی مدل‌های برند" className="flex flex-wrap items-center justify-center gap-3">
      <Button type="button" variant="outline" size="sm" disabled={loading || page <= 1} onClick={() => setPage(value => value - 1)}>قبلی</Button>
      <span className="text-sm">صفحه {toPersianNumber(page)}</span>
      <Button type="button" variant="outline" size="sm" disabled={loading || !data?.next} onClick={() => setPage(value => value + 1)}>بعدی</Button>
    </nav>}
  </section>;
}

export function BrandDetailPage() {
  const navigateTo = useNavigation((state) => state.navigateTo);
  const pageData = useNavigation((state) => state.pageData);
  const brandSlug = typeof pageData?.brandSlug === 'string' ? pageData.brandSlug : '';
  const [brand, setBrand] = useState<CatalogBrand | null>(null);
  const [listings, setListings] = useState<PublicListingSummary[]>([]);
  useFavoriteStatuses(listings.map(item => item.id));
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    if (!brandSlug) {
      return () => controller.abort();
    }
    const timer = window.setTimeout(() => { setLoading(true); setError(''); }, 0);
    void fetchCatalogBrand(brandSlug, controller.signal)
      .then(async (brandResult) => {
        const title = displayName(brandResult);
        const listingPage = await fetchVehicleListings({ brand: title, page: 1, pageSize: 12, summary: true, signal: controller.signal });
        if (controller.signal.aborted) return;
        setBrand(brandResult);
        setListings(listingPage.results);
        setError('');
      })
      .catch((requestError) => {
        if (!controller.signal.aborted) {
          setError(requestError instanceof Error ? requestError.message : 'دریافت اطلاعات برند انجام نشد.');
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [brandSlug, retry]);

  if (!brandSlug) {
    return (
      <div className="mx-auto max-w-xl px-4 py-20 text-center">
        <p className="mb-4 text-red-700">نشانی برند مشخص نیست.</p>
        <Button onClick={() => navigateTo('brands')}>بازگشت به برندها</Button>
      </div>
    );
  }

  if (loading) {
    return <div className="flex min-h-[60vh] items-center justify-center gap-2"><Loader2 className="size-5 animate-spin" /> در حال دریافت اطلاعات برند...</div>;
  }

  if (error || !brand) {
    return (
      <div className="mx-auto max-w-xl px-4 py-20 text-center">
        <p className="mb-4 text-red-700">{error || 'برند پیدا نشد.'}</p>
        <Button className="mb-3" variant="outline" onClick={() => setRetry((value) => value + 1)}>تلاش دوباره</Button>
        <Button onClick={() => navigateTo('brands')}>بازگشت به برندها</Button>
      </div>
    );
  }

  const title = displayName(brand);
  return (
    <section className="min-h-screen bg-background">
      <div className="mx-auto max-w-7xl px-4 py-7">
        <Button variant="ghost" className="mb-4" onClick={() => navigateTo('brands')}>بازگشت به برندها</Button>

        <Card className="mb-8 overflow-hidden p-0">
          <div className="relative min-h-64 overflow-hidden bg-gradient-to-l from-slate-950 to-slate-800 text-white">
            {brand.banner_url && (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={brand.banner_url} alt={`بنر ${title}`} className="absolute inset-0 size-full object-cover" />
            )}
            <div className={`absolute inset-0 ${brand.banner_url ? 'bg-slate-950/70' : 'bg-transparent'}`} />
            <div className="relative grid p-6 md:grid-cols-[1fr_220px] md:items-center md:p-9">
              <div>
              <div className="mb-3 flex flex-wrap items-center gap-2">
                <h1 className="text-2xl font-bold md:text-4xl">{title}</h1>
                {brand.country && <Badge variant="secondary"><MapPin className="size-3" /> {brand.country}</Badge>}
              </div>
              {brand.name_fa && brand.name_fa !== brand.name && <p className="text-white/65">{brand.name}</p>}
              <p className="mt-4 text-sm text-white/75">{toPersianNumber(brand.listing_count)} خودروی فعال در آزادگذر</p>
              <Button className="mt-5 bg-white text-slate-950 hover:bg-white/90" onClick={() => navigateTo('buy', { brands: [title] })}>
                مشاهده همه خودروها <ArrowLeft className="size-4" />
              </Button>
              </div>
              <div className="mt-6 flex h-36 items-center justify-center overflow-hidden rounded-2xl border border-white/20 bg-white/95 p-5 shadow-lg md:mt-0">
                {brand.logo_url ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={brand.logo_url} alt={`لوگوی ${title}`} className="max-h-full max-w-full object-contain" />
                ) : (
                  <span className="text-4xl font-bold text-slate-800">{brand.name.slice(0, 3).toUpperCase()}</span>
                )}
              </div>
            </div>
          </div>
        </Card>

        <BrandModels key={brand.slug} brand={brand} />

        <section>
          <div className="mb-4 flex items-center justify-between gap-3">
            <h2 className="text-lg font-bold">خودروهای فعال {title}</h2>
            {brand.listing_count > listings.length && <Button variant="ghost" onClick={() => navigateTo('buy', { brands: [title] })}>مشاهده همه <ArrowLeft className="size-4" /></Button>}
          </div>
          {listings.length === 0 ? (
            <Card className="p-9 text-center text-sm text-muted-foreground"><Car className="mx-auto mb-3 size-9" />در حال حاضر آگهی فعالی برای این برند وجود ندارد.</Card>
          ) : (
            <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">{listings.map((listing) => <PublicListingCard key={listing.id} listing={listing} />)}</div>
          )}
        </section>
      </div>
    </section>
  );
}
