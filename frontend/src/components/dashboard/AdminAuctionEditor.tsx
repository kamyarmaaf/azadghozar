'use client';

import { useInputsChanged } from '@/hooks/use-inputs-changed';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { OptimizedImage } from '@/components/ui/optimized-image';
import { ApiError, getAuthSessionVersion } from '@/lib/api';
import { normalizeAuthDigits } from '@/lib/auth-input';
import { auctionMoney } from '@/lib/auction-api';
import { cursorFromPageUrl, type CursorPage } from '@/lib/listing-api';
import { AuctionCreationAttempts, getAuctionCandidates, getAuctionConfiguration, saveAuctionDraft, changeAuctionPublication, type AuctionCandidate, type AuctionConfiguration, type AuctionDraft } from '@/lib/admin-auction-api';
import { AuctionDateTimeField, auctionSchedule } from './AuctionDateTimeField';
import { toPersianNumber } from '@/lib/utils';

const errorText = (reason: unknown) => (reason instanceof Error && reason.message.trim()) || 'عملیات انجام نشد. دوباره تلاش کنید.';
const blank = { start_price: '', min_increment: '', deposit_amount: '20000000', starts_at: '', ends_at: '' };
const moneyNames = { start_price: 'قیمت پایه به تومان', min_increment: 'گام افزایش به تومان', deposit_amount: 'بیعانه به تومان' };

export function AdminAuctionEditor({ auctionId, onSaved, onBusy, onExisting }: {
  auctionId?: number; onSaved: (item: AuctionConfiguration) => void; onBusy: (busy: boolean) => void; onExisting: (id: number) => void;
}) {
  const [configuration, setConfiguration] = useState<AuctionConfiguration | null>(null);
  const [loading, setLoading] = useState(!!auctionId);
  const [loadError, setLoadError] = useState('');
  const [loadRevision, setLoadRevision] = useState(0);
  const [selected, setSelected] = useState<AuctionCandidate | null>(null);
  const [fields, setFields] = useState(blank);
  const [query, setQuery] = useState({ q: '', cursor: null as string | null });
  const [candidates, setCandidates] = useState<CursorPage<AuctionCandidate> | null>(null);
  const [candidateError, setCandidateError] = useState('');
  const [candidateLoading, setCandidateLoading] = useState(true);
  const [candidateRevision, setCandidateRevision] = useState(0);
  const [error, setError] = useState('');
  const [existingId, setExistingId] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const writing = useRef(false), alive = useRef(true), attempts = useRef(new AuctionCreationAttempts());
  const editable = !auctionId || !!configuration?.draft_editable;
  useEffect(() => { const creationAttempts = attempts.current; alive.current = true; return () => { alive.current = false; creationAttempts.clear(); }; }, []);
  if (useInputsChanged([auctionId, loadRevision])) {
      if (!(!auctionId)) {
          setLoading(true);
          setLoadError('');
      }
  }
  useEffect(() => {
    if (!auctionId) return;
    const controller = new AbortController();
    void getAuctionConfiguration(auctionId, controller.signal).then(item => {
      if (controller.signal.aborted) return;
      setConfiguration(item); setSelected(item.listing);
      setFields({ start_price: item.start_price, min_increment: item.min_increment, deposit_amount: item.deposit_amount, starts_at: item.starts_at, ends_at: item.ends_at });
    }).catch(reason => { if (!controller.signal.aborted) setLoadError(errorText(reason)); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [auctionId, loadRevision]);
  if (useInputsChanged([auctionId, editable, loading, loadError, query, candidateRevision])) {
      if (!(!editable || loading || loadError)) {
          setCandidateLoading(true);
          setCandidates(null);
          setCandidateError('');
      }
  }
  useEffect(() => {
    if (!editable || loading || loadError) return;
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      void getAuctionCandidates({ ...query, auctionId }, controller.signal).then(page => { if (!controller.signal.aborted) setCandidates(page); })
        .catch(reason => { if (!controller.signal.aborted) setCandidateError(errorText(reason)); })
        .finally(() => { if (!controller.signal.aborted) setCandidateLoading(false); });
    }, query.q.trim() ? 300 : 0);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [auctionId, editable, loading, loadError, query, candidateRevision]);

  async function submit(event: FormEvent) {
    event.preventDefault(); if (writing.current || !editable) return;
    if (!selected) { setError('ابتدا خودروی مزایده را انتخاب کنید.'); return; }
    for (const name of Object.keys(moneyNames) as Array<keyof typeof moneyNames>) {
      const value = fields[name];
      if (!/^[0-9]{1,19}$/.test(value) || BigInt(value) > BigInt('1000000000000000000') || (name !== 'deposit_amount' && BigInt(value) === BigInt(0))) {
        setError(`${moneyNames[name]} معتبر نیست.`); return;
      }
    }
    if (!fields.starts_at || !fields.ends_at) { setError('تاریخ و ساعت شروع و پایان را کامل انتخاب کنید.'); return; }
    if (Date.parse(fields.starts_at) <= Date.now()) { setError('زمان شروع باید در آینده باشد.'); return; }
    if (Date.parse(fields.ends_at) <= Date.parse(fields.starts_at)) { setError('پایان مزایده باید بعد از شروع باشد.'); return; }
    if (selected.expires_at && Date.parse(fields.ends_at) > Date.parse(selected.expires_at)) { setError('پایان مزایده پس از مهلت نمایش آگهی است.'); return; }
    writing.current = true; setBusy(true); onBusy(true); setError(''); setExistingId(null);
    const session = getAuthSessionVersion();
    try {
      const body: AuctionDraft = { listing_id: selected.id, ...fields, expected_listing_updated_at: selected.updated_at, ...(configuration ? { expected_updated_at: configuration.updated_at } : {}) };
      const result = await saveAuctionDraft(body, attempts.current.keyFor(body), auctionId);
      if (!alive.current || session !== getAuthSessionVersion()) return;
      attempts.current.clear(); onSaved(result);
    } catch (reason) {
      if (!alive.current || session !== getAuthSessionVersion()) return;
      setError(errorText(reason));
      if (reason instanceof ApiError && reason.payload && typeof reason.payload === 'object' && 'auction_id' in reason.payload) {
        const id = Number(reason.payload.auction_id); if (Number.isSafeInteger(id) && id > 0) setExistingId(id);
      }
    } finally {
      writing.current = false;
      if (alive.current && session === getAuthSessionVersion()) { setBusy(false); onBusy(false); }
    }
  }
  if (loading) return <p role="status">در حال دریافت پیش‌نویس…</p>;
  if (loadError) return <div className="space-y-3"><p role="alert" className="text-sm text-red-700">{loadError}</p><Button variant="outline" onClick={() => setLoadRevision(value => value + 1)}>دریافت دوبارهٔ پیش‌نویس</Button></div>;
  if (!editable) return <p role="alert" className="text-sm leading-7">قیمت، خودرو و زمان‌بندی این مزایده پس از انتشار یا دریافت پیشنهاد قابل ویرایش نیستند.</p>;
  return <form onSubmit={submit} className="min-w-0 space-y-5">
    <fieldset disabled={busy} className="min-w-0 space-y-3"><legend className="mb-2 text-sm font-semibold">انتخاب خودرو از آگهی‌های فعال</legend>
      <Input aria-label="جست‌وجوی خودروی مزایده" value={query.q} maxLength={100} placeholder="شماره آگهی، برند، مدل یا شهر" onChange={event => setQuery({ q: event.target.value, cursor: null })} />
      {selected && <div className="rounded-xl border border-[#c8a06a] bg-[#faf6ef] p-3 text-sm"><strong>خودروی انتخاب‌شده: {selected.title}</strong><p className="mt-1 text-xs">شماره {toPersianNumber(selected.id)} · {selected.city} · {selected.owner_name}</p><p className="mt-1 text-xs">مهلت نمایش: {selected.expires_at ? auctionSchedule(selected.expires_at) : 'ثبت نشده'}</p></div>}
      {candidateLoading ? <p role="status" className="text-sm">در حال دریافت خودروها…</p> : candidateError ? <div className="space-y-2"><p role="alert" className="text-sm text-red-700">{candidateError}</p><Button type="button" variant="outline" onClick={() => setCandidateRevision(value => value + 1)}>تلاش دوباره برای دریافت خودروها</Button></div> : candidates?.results.length === 0 ? <p className="text-sm text-muted-foreground">آگهی واجد شرایطی پیدا نشد. آگهی باید فعال، دارای مهلت نمایش و فاقد مزایدهٔ تعیین‌تکلیف‌نشده باشد.</p> : <div className="max-h-64 space-y-2 overflow-y-auto rounded-xl border p-2">{candidates?.results.map(item => <button key={item.id} type="button" aria-label={`انتخاب آگهی ${item.id}`} aria-pressed={selected?.id === item.id} onClick={() => { setSelected(item); setError(''); }} className={`flex w-full min-w-0 items-center gap-3 rounded-xl border p-2 text-start text-sm ${selected?.id === item.id ? 'border-[#c8a06a] bg-[#faf6ef]' : ''}`}><OptimizedImage src={item.cover || '/images/car-1.jpg'} alt="" width={112} height={80} className="h-10 w-14 shrink-0 rounded-lg object-cover" /><span className="min-w-0"><strong className="block break-words">{item.title}</strong><small className="text-muted-foreground">شماره {toPersianNumber(item.id)} · {item.city}</small></span></button>)}</div>}
      <nav aria-label="صفحه‌بندی انتخاب خودرو" className="flex gap-3"><Button type="button" variant="outline" size="sm" disabled={candidateLoading || !candidates?.previous} onClick={() => setQuery(value => ({ ...value, cursor: cursorFromPageUrl(candidates?.previous || null) }))}>قبلی</Button><Button type="button" variant="outline" size="sm" disabled={candidateLoading || !candidates?.next} onClick={() => setQuery(value => ({ ...value, cursor: cursorFromPageUrl(candidates?.next || null) }))}>بعدی</Button></nav>
    </fieldset>
    <fieldset disabled={busy} className="grid min-w-0 gap-4 sm:grid-cols-2">{(Object.keys(moneyNames) as Array<keyof typeof moneyNames>).map(name => <label key={name} className="grid min-w-0 gap-2 text-sm">{moneyNames[name]}<Input aria-label={moneyNames[name]} required dir="ltr" inputMode="numeric" value={fields[name]} onChange={event => { const value = normalizeAuthDigits(event.target.value).replace(/[٬,\s]/g, ''); if (/^[0-9]{0,19}$/.test(value)) setFields(previous => ({ ...previous, [name]: value })); }} /><small className="text-muted-foreground">{fields[name] ? auctionMoney(fields[name]) : 'مبلغ را وارد کنید'}</small></label>)}</fieldset>
    <div className="grid min-w-0 gap-4 sm:grid-cols-2"><AuctionDateTimeField key={`start-${auctionId || 'new'}`} label="زمان شروع مزایده" value={fields.starts_at} disabled={busy} onChange={value => setFields(previous => ({ ...previous, starts_at: value }))} /><AuctionDateTimeField key={`end-${auctionId || 'new'}`} label="زمان پایان مزایده" value={fields.ends_at} disabled={busy} onChange={value => setFields(previous => ({ ...previous, ends_at: value }))} /></div>
    <p className="text-xs leading-6 text-muted-foreground">همهٔ مبالغ به تومان و زمان‌ها به وقت تهران هستند. ذخیرهٔ این فرم فقط پیش‌نویس می‌سازد؛ انتشار پس از بررسی جداگانه انجام می‌شود.</p>
    {error && <div className="space-y-2"><p role="alert" className="text-sm text-red-700">{error}</p>{existingId && <Button type="button" variant="outline" onClick={() => onExisting(existingId)}>باز کردن مزایدهٔ شماره {toPersianNumber(existingId)}</Button>}</div>}
    <Button type="submit" disabled={busy}>{busy ? 'در حال ذخیره…' : 'ذخیرهٔ پیش‌نویس'}</Button>
  </form>;
}

export function AdminAuctionPublication({ id, action, onSaved, onBusy }: { id: number; action: 'publish' | 'withdraw' | 'archive'; onSaved: (item: AuctionConfiguration) => void; onBusy: (busy: boolean) => void }) {
  const [item, setItem] = useState<AuctionConfiguration | null>(null);
  const [loading, setLoading] = useState(true), [error, setError] = useState(''), [revision, setRevision] = useState(0), [busy, setBusy] = useState(false);
  const alive = useRef(true), writing = useRef(false);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  if (useInputsChanged([id, revision])) {
      setLoading(true);
      setItem(null);
      setError('');
  }
  useEffect(() => {
    const controller = new AbortController();
    void getAuctionConfiguration(id, controller.signal).then(result => { if (!controller.signal.aborted) setItem(result); })
      .catch(reason => { if (!controller.signal.aborted) setError(errorText(reason)); }).finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [id, revision]);
  async function confirm() {
    if (!item || writing.current) return;
    writing.current = true; setBusy(true); onBusy(true); setError(''); const session = getAuthSessionVersion();
    try {
      const result = await changeAuctionPublication(item, action);
      if (alive.current && session === getAuthSessionVersion()) onSaved(result);
    } catch (reason) {
      if (alive.current && session === getAuthSessionVersion()) setError(errorText(reason));
    } finally {
      writing.current = false;
      if (alive.current && session === getAuthSessionVersion()) { setBusy(false); onBusy(false); }
    }
  }
  const allowed = item && (action === 'publish' ? item.publishable : action === 'withdraw' ? item.withdrawable : item.archivable);
  return <div className="space-y-4 text-sm leading-7">
    {loading && <p role="status">در حال دریافت اطلاعات تازهٔ مزایده…</p>}
    {item && <><p className="font-bold">{item.title} · آگهی شماره {toPersianNumber(item.listing_id)}</p><p>قیمت پایه: {auctionMoney(item.start_price)}<br />گام افزایش: {auctionMoney(item.min_increment)}<br />بیعانه: {auctionMoney(item.deposit_amount)}</p><p>شروع: {auctionSchedule(item.starts_at)}<br />پایان: {auctionSchedule(item.ends_at)}</p>
      <p>{action === 'publish' ? 'این مزایده در فهرست عمومی قرار می‌گیرد و در زمان شروع، پیشنهاد قیمت می‌پذیرد. قیمت و زمان‌بندی پس از انتشار ثابت می‌مانند.' : action === 'withdraw' ? 'انتشار فقط پیش از شروع و بدون پیشنهاد یا بیعانه متوقف می‌شود. قیمت و زمان‌بندی قبلی ثابت می‌مانند.' : 'پیش‌نویس بدون پیشنهاد و بیعانه بایگانی می‌شود و دیگر قابل انتشار نیست. پس از آن می‌توانید برای همین خودرو پیش‌نویس تازه بسازید.'}</p>
      {!allowed && <p className="text-amber-800">{item.publication_block_reason || 'این اقدام برای وضعیت فعلی مزایده مجاز نیست.'}</p>}
    </>}
    {error && <p role="alert" className="text-red-700">{error}</p>}
    {(error || (!loading && !allowed)) && <Button variant="outline" disabled={busy} onClick={() => setRevision(value => value + 1)}>دریافت اطلاعات تازه</Button>}
    <Button disabled={loading || busy || !allowed} onClick={() => void confirm()}>{busy ? 'در حال ثبت…' : action === 'publish' ? 'تأیید و انتشار مزایده' : action === 'withdraw' ? 'تأیید توقف انتشار' : 'تأیید بایگانی پیش‌نویس'}</Button>
  </div>;
}
