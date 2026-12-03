'use client';

import { useInputsChanged } from '@/hooks/use-inputs-changed';
import { useClock } from '@/hooks/use-clock';
import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { auctionMoney, auctionResultLabel, getManagedAuctions, updateManagedAuction, type ManagedAuction } from '@/lib/auction-api';
import { normalizeAuthDigits } from '@/lib/auth-input';
import { getAuthSessionVersion } from '@/lib/api';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { AdminAuctionEditor, AdminAuctionPublication } from './AdminAuctionEditor';
import { auctionSchedule } from './AuctionDateTimeField';
import type { AuctionConfiguration } from '@/lib/admin-auction-api';

export function AdminAuctionsPanel() {
  const [page, setPage] = useState(1);
  const [revision, setRevision] = useState(0);
  const [data, setData] = useState<Awaited<ReturnType<typeof getManagedAuctions>> | null>(null);
  const [editing, setEditing] = useState<number | null>(null);
  const [amount, setAmount] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [confirm, setConfirm] = useState<{ id: number; action: 'buyer' | 'seller' | 'cancelled' } | null>(null);
  const [loading, setLoading] = useState(true);
  const [source, setSource] = useState('');
  const [message, setMessage] = useState('');
  const [editor, setEditor] = useState<{ id?: number } | null>(null);
  const [publication, setPublication] = useState<{ id: number; action: 'publish' | 'withdraw' | 'archive' } | null>(null);
  const alive = useRef(true), writing = useRef(false), formBusy = useRef(false);
  const key = `${page}:${revision}`;
  const displayed = source === key ? data : null;
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);

  if (useInputsChanged([page, revision, key])) {
      setLoading(true);
      setData(null);
      setError('');
      setSource(key);
  }
  useEffect(() => {
    const controller = new AbortController();

    getManagedAuctions(page, controller.signal).then((result) => {
      if (!controller.signal.aborted) setData(result);
    }).catch((reason) => {
      if (!controller.signal.aborted) setError((reason instanceof Error && reason.message.trim()) || 'دریافت مزایده‌ها انجام نشد.');
    }).finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [page, revision, key]);

  async function save(id: number, change: Parameters<typeof updateManagedAuction>[1]) {
    if (writing.current) return;
    writing.current = true;
    const session = getAuthSessionVersion();
    setBusy(true);
    setError('');
    try {
      await updateManagedAuction(id, change);
      if (!alive.current || session !== getAuthSessionVersion()) return;
      setEditing(null); setConfirm(null); setRevision(value => value + 1);
    } catch (reason) {
      if (alive.current && session === getAuthSessionVersion()) setError(reason instanceof Error ? reason.message : 'ذخیره انجام نشد.');
    } finally {
      writing.current = false;
      if (alive.current && session === getAuthSessionVersion()) setBusy(false);
    }
  }

  const now = useClock();
  function statusLabel(auction: ManagedAuction) {
    if (!auction.published && auction.status === 'cancelled' && !auction.winning_amount) return 'پیش‌نویس بایگانی‌شده';
    if (auction.status) return auctionResultLabel[auction.status];
    if (!auction.published) return 'منتشر نشده';
    if (Date.parse(auction.ends_at) <= now) return 'در انتظار ثبت نتیجه';
    return Date.parse(auction.starts_at) > now ? 'در انتظار شروع' : 'در حال برگزاری';
  }

  function saved(item: AuctionConfiguration) {
    setEditor(null); setPublication(null); formBusy.current = false;
    setPage(1); setRevision(value => value + 1);
    setMessage(`اطلاعات مزایدهٔ شماره ${item.id.toLocaleString('fa-IR')} ثبت شد.`);
  }

  return (
    <section aria-label="مدیریت مزایده‌ها" className="min-w-0 space-y-4 rounded-2xl border bg-white p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-bold">مزایده‌ها و پیگیری معامله</h2>
        <div className="flex flex-wrap gap-2"><Button size="sm" disabled={busy} onClick={() => setEditor({})}>ایجاد مزایده</Button><Button variant="outline" size="sm" disabled={busy || loading} onClick={() => { setError(''); setRevision((value) => value + 1); }}>به‌روزرسانی</Button></div>
      </div>
      <p className="text-xs leading-6 text-muted-foreground">خودرو، قیمت پایه، گام افزایش و زمان‌بندی را در پیش‌نویس ثبت کنید؛ انتشار پس از بررسی جداگانه انجام می‌شود.</p>
      {message && <p role="status" className="rounded-xl bg-green-50 p-3 text-sm text-green-800">{message}</p>}
      {error && <div className="space-y-2"><p role="alert" className="text-sm text-red-700">{error}</p><Button variant="outline" size="sm" disabled={busy} onClick={() => setRevision(value => value + 1)}>تلاش دوباره برای دریافت مزایده‌ها</Button></div>}
      {(loading || source !== key) && <p role="status">در حال دریافت مزایده‌ها…</p>}
      {!loading && !error && displayed && !displayed.results.length && <p>مزایده‌ای ثبت نشده است.</p>}
      {displayed?.results.map((auction) => (
        <article key={auction.id} aria-label={`مزایده شماره ${auction.id}`} className="min-w-0 space-y-3 rounded-xl border p-4">
          <h3 className="font-bold">{auction.title} <small className="font-normal text-muted-foreground">#{auction.id}</small></h3>
          <p className="text-sm">{statusLabel(auction)} · بیعانه {auctionMoney(auction.deposit_amount)}</p>
          <p className="text-sm">قیمت پایه {auctionMoney(auction.start_price)} · گام افزایش {auctionMoney(auction.min_increment)}</p>
          <p className="text-xs leading-6 text-muted-foreground">شروع: {auctionSchedule(auction.starts_at)}<br />پایان: {auctionSchedule(auction.ends_at)}</p>
          <div className="flex flex-wrap gap-2">
            {auction.draft_editable && <Button variant="outline" size="sm" disabled={busy} onClick={() => setEditor({ id: auction.id })}>ویرایش پیش‌نویس</Button>}
            {auction.publishable && <Button size="sm" disabled={busy} onClick={() => setPublication({ id: auction.id, action: 'publish' })}>انتشار مزایده</Button>}
            {auction.withdrawable && <Button variant="outline" size="sm" disabled={busy} onClick={() => setPublication({ id: auction.id, action: 'withdraw' })}>توقف انتشار پیش از شروع</Button>}
            {auction.archivable && <Button variant="outline" size="sm" disabled={busy} onClick={() => setPublication({ id: auction.id, action: 'archive' })}>بایگانی پیش‌نویس</Button>}
          </div>
          {!auction.published && !auction.status && auction.publication_block_reason && <p className="text-xs text-amber-800">{auction.publication_block_reason}</p>}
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
      {(displayed?.previous || displayed?.next) && <nav aria-label="صفحه‌بندی مزایده‌ها" className="flex gap-2">
        <Button variant="outline" size="sm" disabled={!displayed.previous || busy || loading} onClick={() => { setData(null); setPage(page - 1); }}>قبلی</Button>
        <Button variant="outline" size="sm" disabled={!displayed.next || busy || loading} onClick={() => { setData(null); setPage(page + 1); }}>بعدی</Button>
      </nav>}
      <Dialog open={!!editor} onOpenChange={open => { if (!open && !formBusy.current) setEditor(null); }}><DialogContent dir="rtl" className="max-h-[90dvh] overflow-y-auto sm:max-w-3xl"><DialogHeader><DialogTitle>{editor?.id ? 'ویرایش پیش‌نویس مزایده' : 'ساخت پیش‌نویس مزایده'}</DialogTitle><DialogDescription>انتخاب خودرو و ثبت شرایط مزایده به تومان و زمان تهران.</DialogDescription></DialogHeader>{editor && <AdminAuctionEditor key={editor.id || 'new'} auctionId={editor.id} onSaved={saved} onBusy={value => { formBusy.current = value; }} onExisting={id => setEditor({ id })} />}</DialogContent></Dialog>
      <Dialog open={!!publication} onOpenChange={open => { if (!open && !formBusy.current) setPublication(null); }}><DialogContent dir="rtl" className="max-h-[90dvh] overflow-y-auto"><DialogHeader><DialogTitle>{publication?.action === 'publish' ? 'بررسی و انتشار مزایده' : publication?.action === 'withdraw' ? 'توقف انتشار مزایده' : 'بایگانی پیش‌نویس مزایده'}</DialogTitle><DialogDescription>پیش از تأیید، اطلاعات تازهٔ مزایده را بررسی کنید.</DialogDescription></DialogHeader>{publication && <AdminAuctionPublication key={`${publication.id}:${publication.action}`} id={publication.id} action={publication.action} onSaved={saved} onBusy={value => { formBusy.current = value; }} />}</DialogContent></Dialog>
    </section>
  );
}
