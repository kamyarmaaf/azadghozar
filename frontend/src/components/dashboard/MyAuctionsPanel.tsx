'use client';

import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { auctionMoney, auctionResultLabel, auctionStatusLabel, getMyAuctions, type MyAuctionSide } from '@/lib/auction-api';
import { buildPageUrl } from '@/lib/routes';

const dateFormat = new Intl.DateTimeFormat('fa-IR', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Tehran' });

export function MyAuctionsPanel({ side }: { side: MyAuctionSide }) {
  const [page, setPage] = useState(1);
  const [revision, setRevision] = useState(0);
  const [data, setData] = useState<Awaited<ReturnType<typeof getMyAuctions>> | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    const controller = new AbortController();
    getMyAuctions(side, page, controller.signal).then((result) => {
      if (!controller.signal.aborted) setData(result);
    }).catch((reason: unknown) => {
      if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : 'دریافت مزایده‌ها انجام نشد.');
    });
    return () => controller.abort();
  }, [side, page, revision]);

  function loadPage(nextPage: number) {
    setData(null);
    setError('');
    setPage(nextPage);
    setRevision((value) => value + 1);
  }

  return (
    <section className="space-y-4 rounded-2xl border bg-card p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-bold">مزایده‌های من</h2>
        <Button type="button" size="sm" variant="outline" disabled={!data && !error} onClick={() => loadPage(page)}>
          {error ? 'تلاش دوباره' : 'به‌روزرسانی'}
        </Button>
      </div>
      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
      {!data && !error && <p role="status" className="text-sm">در حال دریافت مزایده‌ها…</p>}
      {data && !data.results.length && <p className="text-sm text-muted-foreground">
        {side === 'buying' ? 'هنوز در مزایده‌ای پیشنهاد ثبت نکرده‌اید.' : 'هنوز مزایده‌ای برای آگهی‌های شما ثبت نشده است.'}
      </p>}
      {data?.results.map((auction) => (
        <article key={auction.id} className="space-y-2 rounded-xl border p-4 text-sm">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-bold">{auction.title}</h3>
            <a className="font-semibold text-primary underline" href={buildPageUrl('auction-detail', { auctionId: auction.id })}>مشاهدهٔ مزایده</a>
          </div>
          <p>{auctionStatusLabel[auction.status]} · پایان <time dateTime={auction.ends_at}>{dateFormat.format(new Date(auction.ends_at))}</time></p>
          {auction.my_bid && <p>بالاترین پیشنهاد شما · {auctionMoney(auction.my_bid)}</p>}
          {auction.outcome && <p>{auction.outcome === 'won' ? 'شما برنده شدید' : 'پیشنهاد دیگری برنده شد'}</p>}
          {auction.result_status && <p>نتیجه · {auctionResultLabel[auction.result_status]}</p>}
          {(auction.result_status === 'pending' || auction.result_status === 'completed') && <p className="text-muted-foreground">
            خریدار {auction.buyer_confirmed ? 'تأیید شده' : 'در انتظار تأیید'} · فروشنده {auction.seller_confirmed ? 'تأیید شده' : 'در انتظار تأیید'}
          </p>}
        </article>
      ))}
      {(data?.previous || data?.next || page > 1) && <nav aria-label="صفحه‌بندی مزایده‌های من" className="flex items-center gap-3">
        <Button type="button" size="sm" variant="outline" disabled={page <= 1 || (!data && !error)} onClick={() => loadPage(page - 1)}>قبلی</Button>
        <span className="text-sm">صفحهٔ {page.toLocaleString('fa-IR')}</span>
        <Button type="button" size="sm" variant="outline" disabled={!data?.next} onClick={() => loadPage(page + 1)}>بعدی</Button>
      </nav>}
    </section>
  );
}
