'use client';

import Image from 'next/image';
import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, CarFront, ChevronDown, Gavel, Home, IdCard, LayoutGrid, List, Search, ShieldCheck, SlidersHorizontal, UserRound, X } from 'lucide-react';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle, SheetTrigger } from '@/components/ui/sheet';
import { auctionMoney, auctionStatusLabel, listAuctions } from '@/lib/auction-api';
import { resolveMediaUrl } from '@/lib/api';
import { toPersianNumber } from '@/lib/utils';
import { useAuth } from '@/stores/auth';
import { useNavigation, type PageId } from '@/stores/navigation';

type StatusFilter = 'all' | 'active' | 'upcoming' | 'ended';
type SortMode = 'status' | 'newest' | 'ending' | 'price-asc' | 'price-desc' | 'most-bids';
type ViewMode = 'grid' | 'list';
const statusFilters: { value: StatusFilter; label: string }[] = [
  { value: 'all', label: 'همه' }, { value: 'active', label: 'فعال' },
  { value: 'upcoming', label: 'به‌زودی' }, { value: 'ended', label: 'پایان‌یافته' },
];
const sortModes: { value: SortMode; label: string }[] = [
  { value: 'status', label: 'فعال ابتدا' }, { value: 'newest', label: 'جدیدترین' }, { value: 'ending', label: 'نزدیک‌ترین پایان' },
  { value: 'price-asc', label: 'قیمت کمتر' }, { value: 'price-desc', label: 'قیمت بیشتر' },
  { value: 'most-bids', label: 'بیشترین پیشنهاد' },
];
const priceRanges = [
  { value: 'all', label: 'بازه قیمت' }, { value: 'under-5', label: 'تا ۵ میلیارد' },
  { value: '5-15', label: '۵ تا ۱۵ میلیارد' }, { value: '15-30', label: '۱۵ تا ۳۰ میلیارد' },
  { value: 'over-30', label: 'بالای ۳۰ میلیارد' },
];

function AuctionSelect({ label, value, options, onChange, className = '', disabled = false }: {
  label: string; value: string; options: { value: string; label: string }[];
  onChange?: (value: string) => void; className?: string; disabled?: boolean;
}) {
  return <label className={`relative block min-w-0 ${className}`}>
    <span className="sr-only">{label}</span>
    <select disabled={disabled} value={value} onChange={(event) => onChange?.(event.target.value)} className="h-10 w-full appearance-none rounded-[11px] border border-[#E7E3DC] bg-white py-2 pr-3 pl-8 text-right text-xs font-semibold text-[#183B56] outline-none focus:border-[#C8A06A] focus:ring-2 focus:ring-[#C8A06A]/20 disabled:cursor-default">
      {options.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
    </select>
    <ChevronDown className="pointer-events-none absolute top-3 left-2.5 size-4 text-[#697782]" aria-hidden="true" />
  </label>;
}

function AuctionHero({ onActiveClick }: { onActiveClick: () => void }) {
  return <section dir="rtl" aria-labelledby="auction-hero-title" className="relative mb-5 min-h-[208px] overflow-hidden rounded-[20px] bg-[#102B40] text-white shadow-[0_10px_26px_rgba(16,43,64,0.12)] md:mb-5 md:min-h-[282px]">
    <Image src="/images/auction/azadgozar-auction-poster-v1.webp" alt="" fill fetchPriority="high" sizes="(max-width: 767px) 100vw, 90vw" className="object-cover object-[57%_center] md:object-[65%_center]" aria-hidden="true" />
    <div className="absolute inset-0 bg-[linear-gradient(90deg,rgba(9,34,53,0.98)_0%,rgba(9,34,53,0.91)_36%,rgba(9,34,53,0.35)_75%,transparent_100%)] md:bg-[linear-gradient(90deg,rgba(9,34,53,0.98)_0%,rgba(9,34,53,0.94)_36%,rgba(9,34,53,0.15)_72%,transparent_100%)]" aria-hidden="true" />
    <div className="relative z-10 flex min-h-[208px] items-center justify-end px-4 py-5 md:min-h-[282px] md:px-12">
      <div className="w-[66%] max-w-[540px] text-right md:w-[50%]">
        <h1 id="auction-hero-title" className="text-[20px] font-black leading-tight min-[390px]:text-2xl md:text-4xl">مزایده <span className="text-[#E6BE79]">آنلاین</span> خودرو</h1>
        <p className="mt-2 text-[11px] leading-5 text-white/90 md:mt-3 md:text-base">فرصت خرید خودروهای خاص با قیمت رقابتی</p>
        <div className="mt-4 hidden flex-wrap items-center justify-end gap-x-5 gap-y-2 border-t border-white/15 pt-3 text-xs md:flex">
          <span className="inline-flex items-center gap-1.5"><ShieldCheck className="size-4 text-[#E6BE79]" />مشخصات خودرو</span>
          <span className="inline-flex items-center gap-1.5"><Gavel className="size-4 text-[#E6BE79]" />وضعیت مزایده</span>
          <span className="inline-flex items-center gap-1.5"><ShieldCheck className="size-4 text-[#E6BE79]" />زمان‌بندی مزایده</span>
        </div>
        <button type="button" onClick={onActiveClick} className="mt-4 inline-flex h-9 items-center gap-2 rounded-xl bg-[#E6BE79] px-3 text-[10px] font-bold text-[#183B56] shadow-sm transition-colors hover:bg-[#F4D497] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white md:mt-5 md:h-11 md:px-6 md:text-sm"><ArrowLeft className="size-4" />مشاهده مزایده‌های فعال</button>
      </div>
    </div>
  </section>;
}

function AuctionMobileNavigation({ onNavigate, accountPage }: { onNavigate: (page: PageId) => void; accountPage: PageId }) {
  const items: { label: string; page: PageId; icon: typeof Home }[] = [
    { label: 'خانه', page: 'home', icon: Home }, { label: 'خرید', page: 'buy', icon: CarFront },
    { label: 'مزایده‌ها', page: 'auction', icon: Gavel }, { label: 'شناسنامه', page: 'smart-id', icon: IdCard },
    { label: 'حساب من', page: accountPage, icon: UserRound },
  ];
  return <nav dir="rtl" aria-label="ناوبری موبایل مزایده‌ها" className="fixed inset-x-0 bottom-0 z-40 border-t border-[#E7E3DC] bg-white/95 px-2 pt-1.5 pb-[max(0.35rem,env(safe-area-inset-bottom))] shadow-[0_-6px_20px_rgba(16,43,64,0.08)] backdrop-blur md:hidden">
    <div className="mx-auto grid max-w-lg grid-cols-5 gap-1">{items.map(({ label, page, icon: Icon }) => <button key={label} type="button" onClick={() => { if (page !== 'auction') onNavigate(page); }} aria-current={page === 'auction' ? 'page' : undefined} className={`flex min-w-0 flex-col items-center justify-center gap-0.5 rounded-xl py-1 text-[9px] ${page === 'auction' ? 'font-bold text-[#183B56]' : 'text-[#697782]'}`}><span className={`flex size-8 items-center justify-center rounded-full ${page === 'auction' ? 'bg-[#183B56] text-[#E6BE79]' : ''}`}><Icon className="size-[18px]" /></span>{label}</button>)}</div>
  </nav>;
}

export function AuctionPage() {
  const navigateTo = useNavigation((state) => state.navigateTo);
  const user = useAuth((state) => state.currentUser);
  const resultsRef = useRef<HTMLElement>(null);
  const [status, setStatusFilter] = useState<StatusFilter>('all');
  const [priceRange, setPriceFilter] = useState('all');
  const [sort, setSortMode] = useState<string>('status');
  const [view, setView] = useState<ViewMode>('grid');
  const [search, setSearchFilter] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [brand, setBrand] = useState('');
  const [model, setModel] = useState('');
  const activeFilterCount = Number(status !== 'all') + Number(priceRange !== 'all') + Number(Boolean(search.trim())) + Number(Boolean(brand)) + Number(Boolean(model));
  const [page, setPage] = useState(1);
  const [retry, setRetry] = useState(0);
  const [results, setResults] = useState<Awaited<ReturnType<typeof listAuctions>> | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      setLoading(true);
      setError('');
      try {
        const params = new URLSearchParams({ status, brand, model, q: search, price: priceRange, sort, page: String(page) });
        const response = await listAuctions(params, controller.signal);
        if (!controller.signal.aborted) setResults(response);
      } catch (reason) {
        if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : 'دریافت مزایده‌ها انجام نشد.');
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }, 180);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [status, brand, model, search, priceRange, sort, page, retry]);

  function selectBrand(value: string) {
    setBrand(value);
    setModel('');
    setPage(1);
  }

  const brandOptions = [{ value: '', label: 'برند' }, ...(results?.brands ?? []).map((value) => ({ value, label: value }))];
  const modelOptions = [{ value: '', label: 'مدل' }, ...(results?.models ?? []).map((value) => ({ value, label: value }))];

  function clearFilters() {
    selectBrand('');
    setPriceFilter('all');
    setStatusFilter('all');
    setSearchFilter('');
  }

  function showActive() {
    setPage(1);
    setStatusFilter('active');
    resultsRef.current?.focus({ preventScroll: true });
    resultsRef.current?.scrollIntoView({ block: 'start' });
  }

  return (
    <div dir="rtl" className="min-h-screen bg-[#F7F5F1] pb-20 md:pb-0">
      <div className="mx-auto w-full max-w-[84rem] px-4 py-4 sm:px-6 md:px-8 md:py-6 xl:px-10">
        <AuctionHero onActiveClick={showActive} />
        <section id="auction-results" ref={resultsRef} tabIndex={-1} aria-label="فهرست مزایده‌های خودرو" className="scroll-mt-24 focus-visible:outline-[#9B683F]">
        <div className="mb-3 grid grid-cols-4 gap-1.5 md:hidden">{statusFilters.map((item) => <button key={item.value} type="button" onClick={() => { setStatusFilter(item.value); setPage(1); }} aria-pressed={status === item.value} className={`h-9 min-w-0 rounded-xl border px-1 text-[10px] font-bold transition-colors ${status === item.value ? 'border-[#D5A958] bg-[#E6BE79] text-[#183B56]' : 'border-[#E7E3DC] bg-white text-[#183B56]'}`}>{item.label}</button>)}</div>

        <div className="mb-4 hidden flex-wrap items-center gap-2 rounded-[16px] border border-[#E7E3DC] bg-white p-2.5 shadow-[0_3px_12px_rgba(16,43,64,0.05)] md:flex">
          <AuctionSelect label="برند" value={brand} onChange={selectBrand} options={brandOptions} className="w-[105px]" />
          <AuctionSelect label="مدل" value={model} onChange={(value) => { setModel(value); setPage(1); }} options={modelOptions} className="w-[110px]" />
          <AuctionSelect label="قیمت پایه" value={priceRange} onChange={(value) => { setPriceFilter(value); setPage(1); }} options={priceRanges} className="w-[138px]" />
          <AuctionSelect label="وضعیت" value={status} onChange={(value) => { setStatusFilter(value as StatusFilter); setPage(1); }} options={[{ value: 'all', label: 'وضعیت' }, ...statusFilters.slice(1)]} className="w-[118px]" />
          <label className="relative min-w-[150px] flex-1"><span className="sr-only">جستجو در مزایده‌ها</span><Search className="absolute top-3 right-2.5 size-4 text-[#697782]" /><input value={search} onChange={(event) => { setSearchFilter(event.target.value); setPage(1); }} placeholder="جستجو در مزایده‌ها..." className="h-10 w-full rounded-[11px] border border-[#E7E3DC] bg-white pr-9 pl-3 text-xs outline-none focus:border-[#C8A06A]" /></label>
          <AuctionSelect label="مرتب‌سازی" value={sort} onChange={(value) => { setSortMode(value); setPage(1); }} options={sortModes} className="w-[146px]" />
          <div className="flex gap-1 rounded-[11px] border border-[#E7E3DC] p-1"><button type="button" onClick={() => setView('grid')} aria-label="نمایش شبکه‌ای" aria-pressed={view === 'grid'} className={`flex size-8 items-center justify-center rounded-lg ${view === 'grid' ? 'bg-[#183B56] text-white' : 'text-[#183B56]'}`}><LayoutGrid className="size-4" /></button><button type="button" onClick={() => setView('list')} aria-label="نمایش فهرستی" aria-pressed={view === 'list'} className={`flex size-8 items-center justify-center rounded-lg ${view === 'list' ? 'bg-[#183B56] text-white' : 'text-[#183B56]'}`}><List className="size-4" /></button></div>
        </div>

        <div className="mb-3 flex items-center gap-2 md:hidden">
          <button type="button" onClick={() => setSearchOpen((value) => !value)} aria-label="جستجو" aria-expanded={searchOpen} className="flex size-10 shrink-0 items-center justify-center rounded-xl border border-[#E7E3DC] bg-white text-[#183B56]"><Search className="size-4" /></button>
          <AuctionSelect label="مرتب‌سازی" value={sort} onChange={(value) => { setSortMode(value); setPage(1); }} options={sortModes} className="min-w-0 flex-1" />
          <Sheet open={filtersOpen} onOpenChange={setFiltersOpen}>
            <SheetTrigger asChild><button type="button" className="relative flex h-10 shrink-0 items-center gap-1 rounded-xl border border-[#E7E3DC] bg-white px-3 text-xs font-bold text-[#183B56]"><SlidersHorizontal className="size-4" />فیلتر{activeFilterCount > 0 && <span className="rounded-full bg-[#E6BE79] px-1.5 text-[10px]">{toPersianNumber(activeFilterCount)}</span>}</button></SheetTrigger>
            <SheetContent dir="rtl" side="bottom" className="max-h-[85dvh] w-full overflow-y-auto rounded-t-[22px] bg-[#F7F5F1] pb-[env(safe-area-inset-bottom)]">
              <SheetHeader><SheetTitle className="pr-8 text-right">فیلتر مزایده‌ها</SheetTitle><SheetDescription className="text-right">وضعیت، خودرو و بازهٔ قیمت موردنظر را انتخاب کنید.</SheetDescription></SheetHeader>
              <div className="grid gap-3 px-4 pb-5">
                <AuctionSelect label="برند" value={brand} onChange={selectBrand} options={brandOptions} />
                <AuctionSelect label="مدل" value={model} onChange={(value) => { setModel(value); setPage(1); }} options={modelOptions} />
                <AuctionSelect label="قیمت پایه" value={priceRange} onChange={(value) => { setPriceFilter(value); setPage(1); }} options={priceRanges} />
                <AuctionSelect label="وضعیت" value={status} onChange={(value) => { setStatusFilter(value as StatusFilter); setPage(1); }} options={statusFilters} />
                <div className="flex gap-2"><button type="button" onClick={clearFilters} className="h-10 flex-1 rounded-xl border border-[#E7E3DC] bg-white text-xs text-[#183B56]">پاک‌کردن</button><button type="button" onClick={() => setFiltersOpen(false)} className="h-10 flex-1 rounded-xl bg-[#183B56] text-xs font-bold text-white">نمایش نتایج</button></div>
              </div>
            </SheetContent>
          </Sheet>
        </div>
        {searchOpen && <div className="relative mb-3 md:hidden"><Search className="absolute top-3 right-3 size-4 text-[#697782]" /><input autoFocus aria-label="جستجو در مزایده‌ها" value={search} onChange={(event) => { setSearchFilter(event.target.value); setPage(1); }} placeholder="نام خودرو، برند یا مدل" className="h-10 w-full rounded-xl border border-[#E7E3DC] bg-white pr-10 pl-9 text-xs outline-none focus:border-[#C8A06A]" /><button type="button" onClick={() => { setSearchOpen(false); setSearchFilter(''); setPage(1); }} aria-label="بستن جستجو" className="absolute top-3 left-3"><X className="size-4 text-[#697782]" /></button></div>}
        {activeFilterCount > 0 && <div className="mb-3 flex items-center gap-2 text-[11px] text-[#697782]"><button type="button" onClick={clearFilters} className="font-bold text-[#9B683F]">پاک‌کردن فیلترها</button></div>}


          {loading ? <p role="status" className="rounded-xl bg-white p-8 text-center">در حال دریافت مزایده‌ها…</p>
            : error ? <div role="alert" className="rounded-xl bg-white p-8 text-center">
                <p>{error}</p>
                <button type="button" className="mt-3 font-bold text-[#183B56]" onClick={() => setRetry(retry + 1)}>تلاش دوباره</button>
              </div>
            : results?.results.length ? <>
                <div className={view === 'grid' ? 'grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4' : 'grid gap-4'}>
                  {results.results.map((auction) => (
                    <button key={auction.id} type="button" onClick={() => navigateTo('auction-detail', { auctionId: auction.id })}
                      className={`overflow-hidden rounded-[18px] border border-[#E7E3DC] bg-white text-right hover:border-[#C8A06A] ${view === 'list' ? 'flex items-center' : ''}`}>
                      {auction.cover && <div className={view === 'list' ? 'relative aspect-[4/3] w-1/3 shrink-0' : 'relative aspect-[4/3]'}>
                        <Image src={resolveMediaUrl(auction.cover) ?? auction.cover} alt="" fill unoptimized sizes="(min-width: 1024px) 25vw, 50vw" className="object-cover" />
                      </div>}
                      <div className="p-4 text-sm">
                        <span className="text-xs text-[#80542f]">{auctionStatusLabel[auction.status]}</span>
                        <h2 className="mt-1 font-bold">{auction.title}</h2>
                        <p className="mt-2">{auction.highest_bid ? 'بالاترین پیشنهاد' : 'قیمت پایه'} · {auctionMoney(auction.highest_bid ?? auction.start_price)}</p>
                      </div>
                    </button>
                  ))}
                </div>
                {(results.previous || results.next) && <nav aria-label="صفحه‌بندی مزایده‌ها" className="mt-5 flex justify-center gap-5 text-sm">
                  <button type="button" disabled={!results.previous} className="disabled:opacity-40" onClick={() => setPage(page - 1)}>قبلی</button>
                  <span>صفحهٔ {toPersianNumber(page)}</span>
                  <button type="button" disabled={!results.next} className="disabled:opacity-40" onClick={() => setPage(page + 1)}>بعدی</button>
                </nav>}
              </>
            : <div className="rounded-[18px] border border-[#E7E3DC] bg-white p-8 text-center">
                <Gavel className="mx-auto size-8 text-[#C8A06A]" aria-hidden="true" />
                <h2 className="mt-3 text-sm font-bold text-[#183B56]">{activeFilterCount ? 'مزایده‌ای مطابق فیلترها پیدا نشد.' : 'هنوز مزایده‌ای منتشر نشده است.'}</h2>
                <button type="button" onClick={() => navigateTo('auction-detail-preview')} className="mt-3 text-xs font-bold text-[#183B56] hover:underline">پیش‌نمایش جزئیات مزایده</button>
              </div>}
        </section>
      </div>
      <AuctionMobileNavigation onNavigate={navigateTo} accountPage={user?.dashboardPage ?? 'login'} />
    </div>
  );
}
