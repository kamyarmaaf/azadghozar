'use client';

import { useInputsChanged } from '@/hooks/use-inputs-changed';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Loader2, Search } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { OptimizedImage } from '@/components/ui/optimized-image';
import { useNavigation } from '@/stores/navigation';
import { getAuthSessionVersion, resolveMediaUrl } from '@/lib/api';
import { cursorFromPageUrl, listingImageUrl, pendingListingImageUrl, type CursorPage, type ListingCampaign, type VehicleListing } from '@/lib/listing-api';
import { fetchAdminManagedListings, fetchAdminListingDetail, reviewAdminListing, type AdminManagedListing, type ListingReviewAction } from '@/lib/admin-listings-api';
import { formatPrice, toPersianNumber } from '@/lib/utils';

const states = { pending: 'در انتظار بررسی', active: 'فعال', rejected: 'ردشده / متوقف', sold: 'فروخته‌شده', expired: 'منقضی' };
const labels = { approve: 'تأیید و انتشار', reject: 'رد آگهی', stop: 'توقف نمایش', requeue: 'بازگشت به بررسی' };
const date = (value: string | null | undefined) => value ? new Date(value).toLocaleString('fa-IR', { timeZone: 'Asia/Tehran' }) : 'ثبت نشده';
const failure = (reason: unknown) => (reason instanceof Error && reason.message.trim()) || 'عملیات انجام نشد. دوباره تلاش کنید.';
type Query = { q: string; status: string; ordering: string; cursor: string | null };
type Target = Pick<AdminManagedListing, 'id' | 'brand_name' | 'model_name' | 'status' | 'updated_at'>;

export function AdminListingsPanel({ onChanged }: { onChanged: () => void }) {
  const navigate = useNavigation(state => state.navigateTo);
  const [search, setSearch] = useState('');
  const [query, setQuery] = useState<Query>({ q: '', status: '', ordering: 'newest', cursor: null });
  const [data, setData] = useState<CursorPage<AdminManagedListing> | null>(null);
  const [source, setSource] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [revision, setRevision] = useState(0);
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<AdminManagedListing | null>(null);
  const [detail, setDetail] = useState<VehicleListing | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState('');
  const [detailRevision, setDetailRevision] = useState(0);
  const [review, setReview] = useState<{ item: Target; action: ListingReviewAction } | null>(null);
  const [reason, setReason] = useState('');
  const [campaign, setCampaign] = useState<ListingCampaign>('regular');
  const [actionError, setActionError] = useState('');
  const [busy, setBusy] = useState(false);
  const mutating = useRef(false), alive = useRef(true);
  const key = JSON.stringify([query, revision]);
  const displayed = source === key ? data : null;
  const reading = loading || source !== key;
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  useEffect(() => {
    if (search.trim() === query.q) return;
    const timer = window.setTimeout(() => {
      setQuery(previous => previous.q === search.trim() ? previous : { ...previous, q: search.trim(), cursor: null });
      setPage(1);
    }, 300);
    return () => window.clearTimeout(timer);
  }, [search, query.q]);
  if (useInputsChanged([query, revision, key])) {
      setLoading(true);
      setError('');
      setData(null);
      setSource(key);
  }
  useEffect(() => {
    const controller = new AbortController();

    void fetchAdminManagedListings(query, controller.signal).then(result => {
      if (!controller.signal.aborted) {
        setData(result);
        if (!result.results.length && query.cursor) { setQuery(previous => ({ ...previous, cursor: null })); setPage(1); }
      }
    }).catch(reason => { if (!controller.signal.aborted) setError(failure(reason)); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [query, revision, key]);
  if (useInputsChanged([selected, detailRevision])) {
      setDetail(null);
      setDetailError('');
      if (!(!selected)) {
          setDetailLoading(true);
      }
  }
  useEffect(() => {
    const controller = new AbortController();
    if (!selected) return;

    void fetchAdminListingDetail(selected.id, controller.signal).then(result => {
      if (!controller.signal.aborted) setDetail(result);
    }).catch(reason => { if (!controller.signal.aborted) setDetailError(failure(reason)); })
      .finally(() => { if (!controller.signal.aborted) setDetailLoading(false); });
    return () => controller.abort();
  }, [selected, detailRevision]);

  function changeFilter(field: 'status' | 'ordering', value: string) {
    setPage(1); setQuery(previous => ({ ...previous, [field]: value, cursor: null }));
  }
  function move(url: string | null, delta: number) {
    if (!url || reading || busy) return;
    setQuery(previous => ({ ...previous, cursor: cursorFromPageUrl(url) })); setPage(value => Math.max(1, value + delta));
  }
  function openReview(item: Target, action: ListingReviewAction) {
    if (mutating.current) return;
    setReview({ item, action }); setReason(''); setCampaign('regular'); setActionError(''); setMessage('');
  }
  function refresh() { setRevision(value => value + 1); setDetailRevision(value => value + 1); }
  async function submit(event: FormEvent) {
    event.preventDefault(); if (!review || mutating.current) return;
    if (['reject', 'stop'].includes(review.action) && (reason.trim().length < 5 || reason.trim().length > 2000)) {
      setActionError('دلیل باید بین ۵ تا ۲۰۰۰ نویسه باشد.'); return;
    }
    mutating.current = true; setBusy(true); setActionError(''); const session = getAuthSessionVersion();
    try {
      const updated = await reviewAdminListing(review.item.id, review.action, {
        expected_updated_at: review.item.updated_at, reason: reason.trim(), campaign,
      });
      if (!alive.current || session !== getAuthSessionVersion()) return;
      if (selected?.id === updated.id) setSelected(null);
      setReview(null); setMessage(`${labels[review.action]} برای آگهی شمارهٔ ${toPersianNumber(updated.id)} ثبت شد.`);
      refresh(); onChanged();
    } catch (error) {
      if (alive.current && session === getAuthSessionVersion()) setActionError(failure(error));
    } finally {
      mutating.current = false;
      if (alive.current && session === getAuthSessionVersion()) setBusy(false);
    }
  }
  function actions(item: AdminManagedListing | VehicleListing) {
    const unsettled = 'has_unsettled_auction' in item ? item.has_unsettled_auction : selected?.has_unsettled_auction;
    return <div className="flex flex-wrap gap-2">
      {item.status === 'pending' && <>
        <Button size="sm" disabled={busy || !!item.publication_expired} onClick={() => openReview(item, 'approve')}>تأیید</Button>
        <Button size="sm" variant="outline" disabled={busy} onClick={() => openReview(item, 'reject')}>رد</Button>
      </>}
      {item.status === 'active' && (unsettled
        ? <Button size="sm" variant="outline" onClick={() => navigate('admin-dashboard', { section: 'auctions' })}>تعیین تکلیف مزایده</Button>
        : <Button size="sm" variant="outline" className="text-red-700" disabled={busy} onClick={() => openReview(item, 'stop')}>توقف نمایش</Button>)}
      {item.status === 'rejected' && !item.publication_expired && <Button size="sm" variant="outline" disabled={busy} onClick={() => openReview(item, 'requeue')}>بازگشت به بررسی</Button>}
    </div>;
  }
  return <section aria-label="مدیریت جامع آگهی‌ها" className="min-w-0 space-y-4">
    <Card className="min-w-0">
      <CardHeader className="gap-3"><CardTitle className="text-lg">مدیریت همهٔ آگهی‌ها</CardTitle>
        <p className="text-sm leading-7 text-muted-foreground">جست‌وجو در همهٔ وضعیت‌ها، بررسی جزئیات و توقف نمایش با ثبت دلیل. انتشار دوباره از مسیر بررسی و با سهمیه و مهلت قبلی انجام می‌شود.</p>
        <div className="grid min-w-0 gap-3 sm:grid-cols-2 xl:grid-cols-[minmax(240px,1fr)_200px_180px]">
          <label className="relative min-w-0"><span className="sr-only">جست‌وجوی آگهی‌ها</span><Search className="absolute right-3 top-3 size-4 text-muted-foreground" /><Input className="pr-9" value={search} maxLength={100} disabled={busy} onChange={event => setSearch(event.target.value)} placeholder="شماره، خودرو، شهر، نام یا موبایل مالک" /></label>
          <select aria-label="وضعیت آگهی" className="h-10 min-w-0 rounded-xl border bg-background px-3 text-sm" value={query.status} disabled={busy} onChange={event => changeFilter('status', event.target.value)}><option value="">همهٔ وضعیت‌ها</option>{Object.entries(states).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select>
          <select aria-label="ترتیب آگهی‌ها" className="h-10 min-w-0 rounded-xl border bg-background px-3 text-sm" value={query.ordering} disabled={busy} onChange={event => changeFilter('ordering', event.target.value)}><option value="newest">جدیدترین</option><option value="oldest">قدیمی‌ترین</option></select>
        </div>
      </CardHeader>
      <CardContent className="min-w-0 space-y-3 p-0">
        {message && <p role="status" className="mx-4 rounded-xl bg-green-50 p-3 text-sm text-green-800">{message}</p>}
        {reading && <p role="status" className="flex justify-center gap-2 p-8 text-sm"><Loader2 className="size-4 animate-spin" />در حال دریافت آگهی‌ها…</p>}
        {!reading && error && <div className="space-y-3 p-5"><p role="alert" className="text-sm text-red-700">{error}</p><Button variant="outline" onClick={refresh}>تلاش دوباره</Button><Button variant="ghost" onClick={() => { setQuery(previous => ({ ...previous, cursor: null })); setPage(1); }}>صفحهٔ اول</Button></div>}
        {!reading && !error && displayed?.results.length === 0 && <p className="p-8 text-center text-sm text-muted-foreground">آگهی‌ای با این فیلترها پیدا نشد.</p>}
        {!reading && displayed?.results.map(item => <article key={item.id} className="flex min-w-0 flex-col gap-4 border-t p-4 sm:flex-row sm:items-start" aria-label={`آگهی شماره ${item.id}`}>
          <OptimizedImage src={pendingListingImageUrl(item)} alt={`${item.brand_name} ${item.model_name}`} width={160} height={112} sizes="80px" className="h-14 w-20 shrink-0 rounded-lg object-cover" />
          <div className="min-w-0 flex-1 space-y-2"><div className="flex flex-wrap items-center gap-2"><h3 className="break-words text-sm font-bold">{item.brand_name} {item.model_name} {item.trim_name}</h3><Badge variant="outline">{item.status === 'rejected' && item.rejection_reason.startsWith('توقف نمایش توسط مدیر:') ? 'متوقف‌شده' : item.status_label}</Badge>{item.publication_expired && item.status !== 'expired' && <Badge variant="outline">مهلت نمایش پایان یافته</Badge>}</div>
            <p className="break-words text-xs text-muted-foreground">شماره {toPersianNumber(item.id)} · {item.owner_name} · <bdi>{item.owner_phone}</bdi>{item.business_name && ` · ${item.business_name}`} · {item.city}</p>
            <p className="text-xs">{toPersianNumber(item.production_year)} · {item.price === null ? 'تماس بگیرید' : formatPrice(item.price)} · {toPersianNumber(item.view_count)} بازدید</p>
            <p className="text-xs text-muted-foreground">ثبت: {date(item.created_at)} · پایان نمایش: {date(item.expires_at)}</p>
            {item.rejection_reason && <p className="break-words whitespace-pre-wrap text-xs leading-6 text-red-800">{item.rejection_reason}</p>}
            {item.has_unsettled_auction && <p className="text-xs text-amber-800">توقف نمایش به تعیین تکلیف مزایده و معامله نیاز دارد.</p>}
          </div>
          <div className="flex shrink-0 flex-wrap gap-2"><Button size="sm" variant="outline" disabled={busy} onClick={() => setSelected(item)}>جزئیات</Button>{actions(item)}</div>
        </article>)}
        <nav aria-label="صفحه‌بندی مدیریت آگهی‌ها" className="flex flex-wrap items-center justify-center gap-3 border-t p-4">
          <Button variant="outline" size="sm" disabled={reading || busy || !displayed?.previous} onClick={() => move(displayed?.previous || null, -1)}>قبلی</Button>
          <span className="text-xs" aria-live="polite">صفحه {toPersianNumber(page)} · {toPersianNumber(displayed?.results.length || 0)} آگهی در این صفحه</span>
          <Button variant="outline" size="sm" disabled={reading || busy || !displayed?.next} onClick={() => move(displayed?.next || null, 1)}>بعدی</Button>
          <Button variant="ghost" size="sm" disabled={reading || busy} onClick={refresh}>به‌روزرسانی</Button>
        </nav>
      </CardContent>
    </Card>
    <Dialog open={!!selected} onOpenChange={open => { if (!open && !mutating.current) setSelected(null); }}><DialogContent dir="rtl" className="max-h-[88dvh] overflow-y-auto sm:max-w-3xl">
      <DialogHeader><DialogTitle>جزئیات آگهی شماره {toPersianNumber(selected?.id || 0)}</DialogTitle><DialogDescription>اطلاعات تازهٔ آگهی برای بررسی مدیریتی.</DialogDescription></DialogHeader>
      {detailLoading && <p role="status">در حال دریافت جزئیات…</p>}
      {detailError && <div className="space-y-3"><p role="alert" className="text-sm text-red-700">{detailError}</p><Button variant="outline" onClick={() => setDetailRevision(value => value + 1)}>دریافت دوبارهٔ جزئیات</Button></div>}
      {!detailLoading && !detailError && detail && <div className="min-w-0 space-y-4">
        <h3 className="font-bold">{detail.custom_title || `${detail.brand_name} ${detail.model_name} ${detail.trim_name}`}</h3>
        <p className="text-sm">{detail.status_label} · {detail.owner_name} · {detail.city} · <bdi>{detail.contact_number}</bdi></p>
        <p className="text-sm">انتشار: {date(detail.published_at)} · پایان نمایش: {date(detail.expires_at)}</p>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">{detail.image_files.map((file, index) => <a key={file.id} href={resolveMediaUrl(file.file)} target="_blank" rel="noreferrer"><OptimizedImage src={listingImageUrl(detail, index)} alt={`تصویر ${toPersianNumber(index + 1)} خودرو`} width={400} height={280} className="aspect-[4/3] w-full rounded-xl object-cover" /></a>)}</div>
        {(detail.video || detail.video2) && <div className="grid gap-3 sm:grid-cols-2">{[detail.video, detail.video2].filter(Boolean).map(file => <video key={file} src={resolveMediaUrl(file)} controls preload="none" className="w-full rounded-xl" />)}</div>}
        <dl className="grid grid-cols-2 gap-3 text-sm"><div><dt>سال ساخت</dt><dd>{toPersianNumber(detail.production_year)}</dd></div><div><dt>کارکرد</dt><dd>{toPersianNumber(detail.mileage)} کیلومتر</dd></div><div><dt>قیمت</dt><dd>{detail.price === null ? 'توافقی' : formatPrice(detail.price)}</dd></div><div><dt>وضعیت بدنه</dt><dd>{detail.body_condition_label}</dd></div></dl>
        <p className="break-words whitespace-pre-wrap text-sm leading-7">{detail.description || 'شرحی ثبت نشده است.'}</p>
        {detail.rejection_reason && <p className="break-words whitespace-pre-wrap rounded-xl bg-red-50 p-3 text-sm text-red-800">{detail.rejection_reason}</p>}
        {actions(detail)}
      </div>}
    </DialogContent></Dialog>
    <Dialog open={!!review} onOpenChange={open => { if (!open && !mutating.current) setReview(null); }}><DialogContent dir="rtl" className="max-h-[88dvh] overflow-y-auto">
      <DialogHeader><DialogTitle>{review ? labels[review.action] : ''}</DialogTitle><DialogDescription>{review?.item.brand_name} {review?.item.model_name} · شماره {toPersianNumber(review?.item.id || 0)}</DialogDescription></DialogHeader>
      <form onSubmit={submit} className="space-y-4">
        {review?.action === 'approve' && <label className="grid gap-2 text-sm">نوع انتشار<select aria-label="نوع انتشار" disabled={busy} value={campaign} onChange={event => setCampaign(event.target.value as ListingCampaign)} className="h-10 rounded-xl border px-3"><option value="regular">آگهی عادی</option><option value="instant">فروش فوری</option><option value="special">فروش ویژه</option></select></label>}
        {review && ['reject', 'stop'].includes(review.action) && <label className="grid gap-2 text-sm">دلیل تصمیم<Textarea aria-label="دلیل تصمیم" disabled={busy} minLength={5} maxLength={2000} required value={reason} onChange={event => setReason(event.target.value)} /></label>}
        {review?.action === 'stop' && <p className="text-sm leading-7">نمایش عمومی متوقف و وضعیت «ردشده / متوقف» ثبت می‌شود. دلیل برای صاحب آگهی قابل مشاهده است؛ سهمیه و تاریخ پایان نمایش تغییر نمی‌کنند.</p>}
        {review?.action === 'requeue' && <p className="text-sm leading-7">آگهی به صف بررسی بازمی‌گردد و هنوز منتشر نمی‌شود. تأیید بعدی همچنان به پلن معتبر و مهلت باقی‌مانده نیاز دارد.</p>}
        {actionError && <div className="space-y-3"><p role="alert" className="text-sm text-red-700">{actionError}</p><Button type="button" variant="outline" disabled={busy} onClick={() => { setReview(null); refresh(); }}>بستن و دریافت اطلاعات تازه</Button></div>}
        <div className="flex flex-wrap gap-3"><Button type="submit" disabled={busy}>{busy ? 'در حال ثبت…' : 'ثبت تصمیم'}</Button><Button type="button" variant="outline" disabled={busy} onClick={() => setReview(null)}>انصراف</Button></div>
      </form>
    </DialogContent></Dialog>
  </section>;
}
