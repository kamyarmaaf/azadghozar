'use client';

import { useEffect, useState } from 'react';
import { auctionMoney, auctionResultLabel, auctionStatusLabel, getAuction, type AuctionDetail } from '@/lib/auction-api';
import { resolveMediaUrl } from '@/lib/api';
import { AuctionBidForm } from '@/components/auction/AuctionBidForm';
import { ArrowLeft, ClipboardList, Crown, FileText, Gavel, Hourglass, Scale, UserRound } from 'lucide-react';
import { AuctionDetailGallery } from '@/components/auction/AuctionDetailGallery';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useNavigation } from '@/stores/navigation';
import { useAuth } from '@/stores/auth';

function ValueGrid({ items }: { items: Array<[string, string]> }) {
  return <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 xl:grid-cols-4">
    {items.map(([label, value]) => <div key={label} className="min-w-0 rounded-xl border border-[#EEE8DF] bg-[#FBF9F6] px-3 py-2.5"><span className="block text-[11px] text-muted-foreground">{label}</span><strong className="mt-1 block break-words text-xs leading-5 text-brand sm:text-sm" title={value}>{value}</strong></div>)}
  </div>;
}

function AuctionDetailSections({ auction }: { auction: AuctionDetail | null }) {
  const technical: Array<[string, string]> = [
    ['برند', auction?.brand || '—'], ['مدل', auction?.model || '—'], ['تیپ', auction?.trim || '—'], ['سال ساخت', auction?.year.toLocaleString('fa-IR', { useGrouping: false }) ?? '—'],
    ['کارکرد', auction ? auction.mileage.toLocaleString('fa-IR') + ' کیلومتر' : '—'], ['موتور', auction?.engine || '—'], ['گیربکس', auction?.transmission || '—'], ['سوخت', auction?.fuel || '—'], ['انتقال قدرت', auction?.drivetrain || '—'],
  ];
  const appearance: Array<[string, string]> = [
    ['رنگ', auction?.color || '—'], ['نوع بدنه', auction?.body || '—'], ['وضعیت خودرو', auction?.condition || '—'], ['شهر', auction?.city || '—'],
  ];

  return <section className="min-w-0 rounded-[22px] border border-[#E8E1D8] bg-white p-3 shadow-[0_8px_24px] shadow-brand/10 sm:p-4" aria-label="اطلاعات خودرو">
      <Tabs defaultValue="technical" dir="rtl" className="min-w-0"><TabsList className="flex h-auto w-full justify-start gap-1 overflow-x-auto rounded-xl bg-[#F7F5F1] p-1 scrollbar-hide">
        <TabsTrigger value="technical" className="h-10 shrink-0 rounded-lg border border-transparent px-3 text-xs font-semibold data-[state=active]:border-gold data-[state=active]:bg-white data-[state=active]:text-brand"><FileText className="ml-1 size-4" />مشخصات فنی</TabsTrigger>
        <TabsTrigger value="appearance" className="h-10 shrink-0 rounded-lg border border-transparent px-3 text-xs font-semibold data-[state=active]:border-gold data-[state=active]:bg-white data-[state=active]:text-brand">مشخصات ظاهری</TabsTrigger>
        <TabsTrigger value="features" className="h-10 shrink-0 rounded-lg border border-transparent px-3 text-xs font-semibold data-[state=active]:border-gold data-[state=active]:bg-white data-[state=active]:text-brand">امکانات و تجهیزات</TabsTrigger>
        <TabsTrigger value="history" className="h-10 shrink-0 rounded-lg border border-transparent px-3 text-xs font-semibold data-[state=active]:border-gold data-[state=active]:bg-white data-[state=active]:text-brand">وضعیت و سوابق</TabsTrigger>
      </TabsList>
      <TabsContent value="technical" className="mt-4"><ValueGrid items={technical} /></TabsContent>
      <TabsContent value="appearance" className="mt-4"><ValueGrid items={appearance} /></TabsContent>
      <TabsContent value="features" className="mt-4 py-5 text-center text-sm text-muted-foreground">{auction?.description || 'توضیحاتی ثبت نشده است.'}</TabsContent>
      <TabsContent value="history" className="mt-4"><ValueGrid items={[["وضعیت خودرو", auction?.condition || "—"]]} /></TabsContent>
      </Tabs>
  </section>;
}

const supportCards = [
  { title: 'پروفایل فروشنده', icon: UserRound },
  { title: 'گزارش کارشناسی', icon: ClipboardList },
  { title: 'شرایط و قوانین مزایده', icon: Scale },
];

function AuctionDetailSupportCards() {
  return (
    <div className="min-w-0 space-y-3">
      {supportCards.map(({ title, icon: Icon }) => (
        <section key={title} className="rounded-[20px] border border-[#E8E1D8] bg-white p-4 shadow-[0_8px_24px] shadow-brand/10">
          <h2 className="flex items-center gap-2 text-sm font-bold text-brand">
            <Icon className="size-4 text-gold-dark" aria-hidden="true" />
            {title}
          </h2>
          <p className="mt-2 text-xs text-muted-foreground">پس از انتشار مزایده</p>
        </section>
      ))}
    </div>
  );
}

function AuctionDetailBidPanel({ auction, refresh }: { auction: AuctionDetail | null; refresh: () => void }) {
  const navigateTo = useNavigation((state) => state.navigateTo);
  const terms = [['قیمت پایه', auction?.start_price], ['حداقل گام افزایش', auction?.min_increment]];
  const panelRow = 'flex items-center justify-between gap-2 rounded-lg border border-[#E8E1D8] bg-white px-3 py-2.5 text-brand shadow-sm shadow-brand/10';

  return (
    <aside className="min-w-0 rounded-[24px] border border-[#183B56] bg-[#183B56] p-4 text-white shadow-[0_14px_32px] shadow-brand/20 sm:p-5">
      <h1 className="text-xl font-extrabold leading-8">{auction?.title ?? 'پیش‌نمایش جزئیات مزایده'}</h1>
      {!auction && <p className="mt-1 text-xs leading-6 text-white/85">برای ثبت پیشنهاد، یکی از مزایده‌های فعال را باز کنید.</p>}
      <span className="mt-3 inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/10 px-3 py-1.5 text-xs font-bold">
        <span className="size-2 rounded-full bg-gold" aria-hidden="true" />
        {auction ? auctionStatusLabel[auction.status] : 'پیش‌نمایش'}
      </span>
      {auction?.result_status && <p className="mt-3 text-sm">نتیجهٔ مزایده · {auctionResultLabel[auction.result_status]}</p>}
      {auction?.winning_amount && <div className="mt-3 space-y-2 rounded-xl bg-white/10 p-3 text-sm">
        <p>پیشنهاد برنده · {auctionMoney(auction.winning_amount)}</p>
        {auction.winner && <p>برنده · <button type="button" className="underline" onClick={() => navigateTo('auction-profile', { userId: auction.winner?.id })}>{auction.winner.name}</button></p>}
        {auction.seller && <p>فروشنده · <button type="button" className="underline" onClick={() => navigateTo('auction-profile', { userId: auction.seller?.id })}>{auction.seller.name}</button></p>}
      </div>}
      <dl className="mt-3 space-y-1.5 text-xs">
        <div className={panelRow}>
          <dt className="flex items-center gap-1.5"><Hourglass className="size-3.5 text-gold" aria-hidden="true" />زمان‌بندی مزایده</dt>
          <dd>{auction ? new Date(auction.starts_at).toLocaleString('fa-IR') + ' تا ' + new Date(auction.ends_at).toLocaleString('fa-IR') : '—'}</dd>
        </div>
        <div className={panelRow}>
          <dt className="flex items-center gap-1.5"><Crown className="size-3.5 text-gold" aria-hidden="true" />بالاترین پیشنهاد</dt>
          <dd>{auction?.highest_bid ? auctionMoney(auction.highest_bid) : '—'}</dd>
        </div>
        {terms.map(([label, amount]) => <div key={label} className={panelRow}><dt>{label}</dt><dd>{amount ? auctionMoney(amount) : '—'}</dd></div>)}
      </dl>
      {!auction && <button type="button" disabled className="mt-3 flex h-11 w-full cursor-not-allowed items-center justify-center gap-2 rounded-xl bg-white/15 text-sm font-bold text-white/85">
        <Gavel className="size-4" aria-hidden="true" />
        ثبت پیشنهاد
      </button>}
      {auction && <AuctionBidForm auction={auction} refresh={refresh} />}
      {Boolean(auction?.bids.length) && <section className="mt-4 border-t border-white/20 pt-4" aria-label="آخرین پیشنهادها">
        <h2 className="mb-2 text-sm font-bold">آخرین پیشنهادها</h2>
        <ul className="space-y-2 text-xs">
          {auction?.bids.map((bid) => <li key={bid.id} className="flex flex-wrap justify-between gap-2 rounded-lg bg-white/10 p-2.5">
            <strong>{auctionMoney(bid.amount)}</strong><time dateTime={bid.created_at}>{new Date(bid.created_at).toLocaleString('fa-IR')}</time>
          </li>)}
        </ul>
      </section>}
    </aside>
  );
}

export function AuctionDetailPage() {
  const { navigateTo, pageData } = useNavigation();
  const signedIn = useAuth((state) => Boolean(state.currentUser));
  const id = pageData?.auctionId ? String(pageData.auctionId) : '';
  const [auction, setAuction] = useState<AuctionDetail | null>(null);
  const [error, setError] = useState('');
  const [revision, setRevision] = useState(0);
  const refresh = () => setRevision((previous) => previous + 1);

  useEffect(() => {
    if (!id) return;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    async function load() {
      try {
        const response = await getAuction(id, controller.signal, signedIn);
        if (controller.signal.aborted) return;
        setAuction(response);
        setError('');
        if (response.status === 'active' || response.status === 'upcoming') timer = setTimeout(load, 8000);
      } catch (reason) {
        if (!controller.signal.aborted) {
          setError(reason instanceof Error ? reason.message : 'دریافت مزایده انجام نشد.');
        }
      }
    }
    void load();
    return () => { controller.abort(); clearTimeout(timer); };
  }, [id, revision, signedIn]);

  if (id && (error || !auction)) return (
    <div className="mx-auto my-8 max-w-xl rounded-2xl border bg-white p-8 text-center">
      <p role={error ? 'alert' : 'status'}>{error || 'در حال دریافت جزئیات مزایده…'}</p>
      {error && <button type="button" onClick={refresh} className="mt-3 font-bold">تلاش دوباره</button>}
      <button type="button" onClick={() => navigateTo('auction')} className="mt-3 ms-4 font-bold">بازگشت به مزایده‌ها</button>
    </div>
  );

  return <div dir="rtl" className="min-h-screen overflow-x-clip bg-[#F7F5F1] pb-24 pt-5 text-brand [&_button:focus-visible]:outline-2 [&_button:focus-visible]:outline-offset-2 [&_button:focus-visible]:outline-brand sm:pt-7 md:pb-10">
    <div className="mx-auto w-full min-w-0 max-w-[84rem] px-4 sm:px-6 md:px-8 xl:px-10">
      <nav aria-label="مسیر صفحه" className="mb-4 flex flex-wrap items-center gap-2 text-xs text-muted-foreground"><button type="button" onClick={() => navigateTo('home')} className="hover:text-brand">خانه</button><span>›</span><button type="button" onClick={() => navigateTo('auction')} className="hover:text-brand">مزایده خودرو</button><span>›</span><span className="font-semibold text-brand">{auction?.title ?? 'پیش‌نمایش جزئیات'}</span></nav>
      <div className="grid min-w-0 gap-3.5 lg:grid-cols-[minmax(0,1.18fr)_minmax(0,0.9fr)] lg:items-start lg:gap-4">
        <div className="contents lg:col-start-1 lg:row-start-1 lg:flex lg:min-w-0 lg:flex-col lg:gap-4">
          <div className="order-1 min-w-0"><AuctionDetailGallery images={auction?.images.map((image) => resolveMediaUrl(image) ?? image) ?? []} title={auction?.title ?? 'گالری تصاویر خودرو'} /></div>
          <div className="order-2 min-w-0"><AuctionDetailSections auction={auction} /></div>
          <div className="order-4 min-w-0">{!auction && <AuctionDetailSupportCards />}</div>
        </div>
        <div className="order-3 min-w-0 lg:order-none lg:col-start-2 lg:row-start-1"><AuctionDetailBidPanel auction={auction} refresh={refresh} /></div>
      </div>
      <button type="button" onClick={() => navigateTo('auction')} className="mt-5 inline-flex items-center gap-1.5 text-xs font-semibold text-brand hover:underline">مشاهده همه مزایده‌ها <ArrowLeft className="size-3.5" /></button>
    </div>
  </div>;
}
