'use client';

import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { auctionMoney, auctionResultLabel, auctionStatusLabel, getMyAuctions, getBusinessAuctions, type AuctionStatus, type MyAuctionSide } from '@/lib/auction-api';
import { buildPageUrl } from '@/lib/routes';
import { useAuth } from '@/stores/auth';

const dateFormat = new Intl.DateTimeFormat('fa-IR', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Tehran' });

type Props = { side: MyAuctionSide; scope?: 'business' | 'personal' };

export function MyAuctionsPanel({ side, scope = 'personal' }: Props) {
  const user = useAuth(state => state.currentUser);
  return <AuctionHistory key={`${user?.id}:${user?.businessAccess?.id}:${side}:${scope}`} side={side} scope={scope} />;
}

function AuctionHistory({ side, scope }: Required<Props>) {
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState<AuctionStatus | 'all'>('all');
  const [revision, setRevision] = useState(0);
  const [data, setData] = useState<Awaited<ReturnType<typeof getMyAuctions>> | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    const controller = new AbortController();
    const pending = scope === 'business' ? getBusinessAuctions(page, status, controller.signal) : getMyAuctions(side, page, controller.signal);
    pending.then((result) => {
      if (!controller.signal.aborted) setData(result);
    }).catch((reason: unknown) => {
      if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : 'دریافت مزایده‌ها انجام نشد.');
    });
    return () => controller.abort();
  }, [side, scope, status, page, revision]);

  function loadPage(nextPage: number) {
    setData(null);
    setError('');
    setPage(nextPage);
    setRevision((value) => value + 1);
  }

  return (
    <section aria-label={scope === 'business' ? 'فهرست مزایده‌های مجموعه' : 'فهرست مزایده‌های شخصی'} className="min-w-0 space-y-4 rounded-2xl border bg-card p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-bold">{scope === 'business' ? 'مزایده‌های مجموعه' : 'مزایده‌های من'}</h2>
        <Button type="button" size="sm" variant="outline" disabled={!data && !error} onClick={() => loadPage(page)}>
          {error ? 'تلاش دوباره' : 'به‌روزرسانی'}
        </Button>
      </div>
      {scope === 'business' && <>
        <p className="text-sm leading-7 text-muted-foreground">مزایدهٔ خودروهای مجموعه، شامل آگهی‌های ثبت‌شده توسط اعضا. انتشار، تنظیم شرایط و تأیید معامله توسط مدیر سامانه انجام می‌شود.</p>
        <label className="flex flex-wrap items-center gap-2 text-sm">وضعیت مزایده
          <select aria-label="وضعیت مزایده" value={status} onChange={event => { setStatus(event.target.value as AuctionStatus | 'all'); setPage(1); setData(null); setError(''); }} className="h-10 max-w-full rounded-xl border bg-background px-3">
            <option value="all">همه وضعیت‌ها</option>
            {Object.entries(auctionStatusLabel).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </label>
      </>}
      {scope === 'personal' && side === 'buying' && <p className="text-sm text-muted-foreground">پیشنهادهایی که با حساب شخصی خودتان ثبت کرده‌اید.</p>}
      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
      {!data && !error && <p role="status" className="text-sm">در حال دریافت مزایده‌ها…</p>}
      {data && !data.results.length && <p className="text-sm text-muted-foreground">
        {scope === 'business' ? status === 'all' ? 'هنوز مزایده‌ای برای خودروهای مجموعه ثبت نشده است.' : 'مزایده‌ای با این وضعیت پیدا نشد.' : side === 'buying' ? 'هنوز در مزایده‌ای پیشنهاد ثبت نکرده‌اید.' : 'هنوز مزایده‌ای برای آگهی‌های شما ثبت نشده است.'}
      </p>}
      {data?.results.map((auction) => (
        <article key={auction.id} className="min-w-0 space-y-3 rounded-xl border p-4 text-sm">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="min-w-0 break-words font-bold">{auction.title}</h3>
            <a className="font-semibold text-primary underline" href={buildPageUrl('auction-detail', { auctionId: auction.id })}>مشاهدهٔ مزایده</a>
          </div>
          <p>{auctionStatusLabel[auction.status]} · پایان <time dateTime={auction.ends_at}>{dateFormat.format(new Date(auction.ends_at))}</time></p>
          {scope === 'business' && <dl className="grid gap-3 rounded-xl bg-muted/40 p-3 sm:grid-cols-2">
            {auction.starts_at && <div><dt className="text-xs text-muted-foreground">شروع مزایده</dt><dd className="mt-1"><time dateTime={auction.starts_at}>{dateFormat.format(new Date(auction.starts_at))}</time></dd></div>}
            {auction.start_price && <div><dt className="text-xs text-muted-foreground">قیمت پایه</dt><dd className="mt-1">{auctionMoney(auction.start_price)}</dd></div>}
            <div><dt className="text-xs text-muted-foreground">بالاترین پیشنهاد</dt><dd className="mt-1">{auction.highest_bid ? auctionMoney(auction.highest_bid) : 'هنوز پیشنهادی ثبت نشده'}</dd></div>
            {auction.deposit_amount !== undefined && <div><dt className="text-xs text-muted-foreground">بیعانه ورود</dt><dd className="mt-1">{auctionMoney(auction.deposit_amount)}</dd></div>}
            <div><dt className="text-xs text-muted-foreground">تعداد پیشنهادها</dt><dd className="mt-1">{auction.bid_count?.toLocaleString('fa-IR')}</dd></div>
            {auction.winning_amount && <div><dt className="text-xs text-muted-foreground">مبلغ پیشنهاد برنده</dt><dd className="mt-1">{auctionMoney(auction.winning_amount)}</dd></div>}
          </dl>}
          {auction.my_bid && <p>بالاترین پیشنهاد شما · {auctionMoney(auction.my_bid)}</p>}
          {auction.outcome && <p>{auction.outcome === 'won' ? 'شما برنده شدید' : 'پیشنهاد دیگری برنده شد'}</p>}
          {auction.result_status && <p>نتیجه · {auctionResultLabel[auction.result_status]}</p>}
          {auction.status === 'ended' && !auction.result_status && <p className="text-muted-foreground">در انتظار ثبت نتیجهٔ نهایی</p>}
          {(auction.result_status === 'pending' || auction.result_status === 'completed') && <p className="text-muted-foreground">
            خریدار {auction.buyer_confirmed ? 'تأیید شده' : 'در انتظار تأیید'} · فروشنده {auction.seller_confirmed ? 'تأیید شده' : 'در انتظار تأیید'}
          </p>}
        </article>
      ))}
      {(data?.previous || data?.next || page > 1) && <nav aria-label="صفحه‌بندی مزایده‌های من" className="flex items-center gap-3">
        <Button type="button" size="sm" variant="outline" disabled={page <= 1 || (!data && !error)} onClick={() => loadPage(page - 1)}>قبلی</Button>
        <span className="text-sm">صفحهٔ {page.toLocaleString('fa-IR')}{data ? ` · ${data.count.toLocaleString('fa-IR')} مزایده` : ''}</span>
        <Button type="button" size="sm" variant="outline" disabled={!data?.next} onClick={() => loadPage(page + 1)}>بعدی</Button>
      </nav>}
    </section>
  );
}
