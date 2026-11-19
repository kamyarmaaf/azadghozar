'use client';

import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { auctionMoney, auctionResultLabel, getManagedAuctions, updateManagedAuction, type ManagedAuction } from '@/lib/auction-api';
import { normalizeAuthDigits } from '@/lib/auth-input';

export function AdminAuctionsPanel() {
  const [page, setPage] = useState(1);
  const [revision, setRevision] = useState(0);
  const [data, setData] = useState<Awaited<ReturnType<typeof getManagedAuctions>> | null>(null);
  const [editing, setEditing] = useState<number | null>(null);
  const [amount, setAmount] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [confirm, setConfirm] = useState<{ id: number; action: 'buyer' | 'seller' | 'cancelled' } | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    getManagedAuctions(page, controller.signal).then((result) => {
      if (!controller.signal.aborted) setData(result);
    }).catch((reason) => {
      if (!controller.signal.aborted) setError(reason.message);
    });
    return () => controller.abort();
  }, [page, revision]);

  async function save(id: number, change: Parameters<typeof updateManagedAuction>[1]) {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await updateManagedAuction(id, change);
      setEditing(null);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'ذخیره انجام نشد.');
    } finally {
      setConfirm(null);
      setRevision((value) => value + 1);
      setBusy(false);
    }
  }

  function statusLabel(auction: ManagedAuction) {
    if (auction.status) return auctionResultLabel[auction.status];
    if (!auction.published) return 'منتشر نشده';
    if (Date.parse(auction.ends_at) <= Date.now()) return 'در انتظار ثبت نتیجه';
    return Date.parse(auction.starts_at) > Date.now() ? 'در انتظار شروع' : 'در حال برگزاری';
  }

  return (
    <section className="space-y-4 rounded-2xl border bg-white p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-bold">مزایده‌ها و پیگیری معامله</h2>
        <Button variant="outline" size="sm" onClick={() => { setError(''); setRevision((value) => value + 1); }}>به‌روزرسانی</Button>
      </div>
      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
      {!data && !error && <p role="status">در حال دریافت مزایده‌ها…</p>}
      {data && !data.results.length && <p>مزایده‌ای ثبت نشده است.</p>}
      {data?.results.map((auction) => (
        <article key={auction.id} className="space-y-3 rounded-xl border p-4">
          <h3 className="font-bold">{auction.title} <small className="font-normal text-muted-foreground">#{auction.id}</small></h3>
          <p className="text-sm">{statusLabel(auction)} · بیعانه {auctionMoney(auction.deposit_amount)}</p>
          {auction.seller && <p className="text-sm">فروشنده {auction.seller}</p>}
          {auction.winner && auction.winning_amount && <p className="text-sm">برنده {auction.winner} · {auctionMoney(auction.winning_amount)}</p>}
          {auction.deposit_editable && (editing === auction.id ? (
            <form className="flex flex-wrap items-end gap-2" onSubmit={(event) => {
              event.preventDefault();
              if (amount) void save(auction.id, { deposit_amount: amount });
            }}>
              <label className="text-sm">بیعانه به تومان
                <Input required dir="ltr" inputMode="numeric" value={amount} onChange={(event) => {
                  const value = normalizeAuthDigits(event.target.value).replace(/[٬,\s]/g, '');
                  if (/^[0-9]{0,19}$/.test(value)) setAmount(value);
                }} />
              </label>
              <Button disabled={busy}>ذخیره بیعانه</Button>
              <Button type="button" variant="outline" disabled={busy} onClick={() => setEditing(null)}>انصراف</Button>
            </form>
          ) : <Button variant="outline" size="sm" onClick={() => { setEditing(auction.id); setAmount(auction.deposit_amount); }}>تغییر بیعانه</Button>)}
          {(auction.status === 'pending' || auction.status === 'completed') && <p className="text-sm">
            خریدار {auction.buyer_confirmed ? 'تأیید شده' : 'در انتظار تأیید'} · فروشنده {auction.seller_confirmed ? 'تأیید شده' : 'در انتظار تأیید'}
          </p>}
          {(auction.status === 'pending' || auction.status === 'completed') && (confirm?.id === auction.id ? (
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-sm">{confirm.action === 'cancelled' ? 'معامله لغو شود؟' : `انجام معامله برای ${confirm.action === 'buyer' ? 'خریدار' : 'فروشنده'} تأیید شود؟`}</span>
              <Button size="sm" disabled={busy} onClick={() => void save(auction.id, confirm.action === 'cancelled' ? { status: 'cancelled' } : { confirm_party: confirm.action })}>تأیید</Button>
              <Button size="sm" variant="outline" disabled={busy} onClick={() => setConfirm(null)}>انصراف</Button>
            </div>
          ) : <div className="flex flex-wrap gap-2">
            {!auction.buyer_confirmed && <Button variant="outline" size="sm" disabled={busy} onClick={() => setConfirm({ id: auction.id, action: 'buyer' })}>تأیید خریدار</Button>}
            {!auction.seller_confirmed && <Button variant="outline" size="sm" disabled={busy} onClick={() => setConfirm({ id: auction.id, action: 'seller' })}>تأیید فروشنده</Button>}
            {auction.status === 'pending' && <Button variant="outline" size="sm" disabled={busy} onClick={() => setConfirm({ id: auction.id, action: 'cancelled' })}>لغو معامله</Button>}
          </div>)}
        </article>
      ))}
      {(data?.previous || data?.next) && <nav aria-label="صفحه‌بندی مزایده‌ها" className="flex gap-2">
        <Button variant="outline" size="sm" disabled={!data.previous || busy} onClick={() => { setData(null); setPage(page - 1); }}>قبلی</Button>
        <Button variant="outline" size="sm" disabled={!data.next || busy} onClick={() => { setData(null); setPage(page + 1); }}>بعدی</Button>
      </nav>}
    </section>
  );
}
