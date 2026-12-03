'use client';

import { useInputsChanged } from '@/hooks/use-inputs-changed';
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Star } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { businessReviewsApi as api, reviewStatusLabels, type BusinessReview, type ReviewPage } from '@/lib/business-reviews-api';
import { getAuthSessionVersion } from '@/lib/api';
import { useAuth } from '@/stores/auth';
import { useNavigation } from '@/stores/navigation';
import { toPersianNumber } from '@/lib/utils';

const dateFormat = new Intl.DateTimeFormat('fa-IR', { dateStyle: 'medium', timeZone: 'Asia/Tehran' });
const panel = 'min-w-0 rounded-2xl border border-[#e6e0d8] bg-white p-4 sm:p-5';
function Stars({ rating }: { rating: number }) {
  return <span role="img" aria-label={`${toPersianNumber(rating)} از ۵ ستاره`} className="inline-flex items-center gap-1 text-[#a97b3d]">{[1, 2, 3, 4, 5].map(value => <Star key={value} aria-hidden="true" className={`size-4 ${value <= rating ? 'fill-current' : ''}`} />)}</span>;
}
function ReviewCard({ review, children }: { review: BusinessReview; children?: ReactNode }) {
  return <article className={`${panel} space-y-3 break-words`}>
    <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="font-bold">{review.author_name}</h3><Stars rating={review.rating} /></div>
    <time className="block text-xs text-muted-foreground" dateTime={review.created_at}>{dateFormat.format(new Date(review.created_at))}</time>
    <p className="whitespace-pre-wrap text-sm leading-7">{review.text}</p>
    {review.reply && <div className="space-y-2 rounded-xl bg-[#f7f3ec] p-3"><p className="text-xs font-bold text-[#183B56]">پاسخ مجموعه</p><p className="whitespace-pre-wrap text-sm leading-7">{review.reply}</p></div>}
    {children}
  </article>;
}
function ReviewSummary({ data }: { data: ReviewPage | null }) {
  return <p className="flex flex-wrap items-center gap-2 text-sm text-[#183B56]"><Star className="size-4 text-[#a97b3d]" />{data?.summary?.average != null ? `${toPersianNumber(data.summary.average)} از ۵ · ${toPersianNumber(data.summary.count)} نظر منتشرشده` : 'هنوز امتیازی منتشر نشده است.'}</p>;
}
function Pager({ page, data, loading, onPage }: { page: number; data: ReviewPage | null; loading: boolean; onPage: (page: number) => void }) {
  return <nav aria-label="صفحه‌بندی نظرات" className="flex flex-wrap items-center justify-center gap-3 py-3 text-sm">
    <Button type="button" variant="outline" size="sm" disabled={loading || page <= 1} onClick={() => onPage(page - 1)}>قبلی</Button>
    <span>صفحه {toPersianNumber(page)}{data ? ` · ${toPersianNumber(data.count)} نظر` : ''}</span>
    <Button type="button" variant="outline" size="sm" disabled={loading || !data?.next} onClick={() => onPage(page + 1)}>بعدی</Button>
  </nav>;
}
function useMutation() {
  const [busy, setBusy] = useState(false), [error, setError] = useState(''), [message, setMessage] = useState('');
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  async function run<T>(work: () => Promise<T>, done: (result: T) => void, success: string) {
    if (busy) return;
    const session = getAuthSessionVersion();
    setBusy(true); setError(''); setMessage('');
    try {
      const result = await work();
      if (!alive.current || session !== getAuthSessionVersion()) return;
      done(result); setMessage(success);
    } catch (reason) {
      if (alive.current && session === getAuthSessionVersion()) setError(reason instanceof Error ? reason.message : 'عملیات انجام نشد.');
    } finally { if (alive.current && session === getAuthSessionVersion()) setBusy(false); }
  }
  return { busy, error, message, run };
}
function Feedback({ error, message }: { error: string; message: string }) {
  return <>{error && <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-800">{error}</p>}{message && <p role="status" className="rounded-xl bg-emerald-50 p-3 text-sm text-emerald-800">{message}</p>}</>;
}

export function PublicBusinessReviews({ slug, businessId, kind }: { slug: string; businessId: number; kind: 'gallery' | 'agency' }) {
  const user = useAuth(state => state.currentUser);
  return <PublicReviews key={`${slug}:${user?.id}:${user?.businessAccess?.id}`} slug={slug} businessId={businessId} kind={kind} />;
}
function PublicReviews({ slug, businessId, kind }: { slug: string; businessId: number; kind: 'gallery' | 'agency' }) {
  const user = useAuth(state => state.currentUser), navigate = useNavigation(state => state.navigateTo);
  const [page, setPage] = useState(1), [revision, setRevision] = useState(0);
  const [data, setData] = useState<ReviewPage | null>(null), [error, setError] = useState(''), [loading, setLoading] = useState(true);
  const [own, setOwn] = useState<BusinessReview | null | undefined>(undefined), [ownError, setOwnError] = useState('');
  const [rating, setRating] = useState(0), [text, setText] = useState('');
  const mutation = useMutation();
  const affiliated = user?.businessAccess?.id === businessId;
  if (useInputsChanged([slug, page, revision])) {
      setLoading(true);
      setData(null);
      setError('');
  }
  useEffect(() => {
    const controller = new AbortController();
    api.list(slug, page, controller.signal).then(result => { if (!controller.signal.aborted) setData(result); })
      .catch(reason => { if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : 'دریافت نظرات انجام نشد.'); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [slug, page, revision]);
  const ownUserId = user?.id;
  if (useInputsChanged([slug, ownUserId, revision])) {
      if (!(!user)) {
          setOwnError('');
      }
  }
  useEffect(() => {
    if (!ownUserId) return;
    const controller = new AbortController();
    api.own(slug, controller.signal).then(review => {
      if (controller.signal.aborted) return;
      setOwn(review); setRating(review?.rating ?? 0); setText(review?.text ?? '');
    }).catch(reason => { if (!controller.signal.aborted) setOwnError(reason instanceof Error ? reason.message : 'دریافت نظر شما انجام نشد.'); });
    return () => controller.abort();
  }, [slug, ownUserId, revision]);
  function save(event: FormEvent) {
    event.preventDefault();
    void mutation.run(() => api.save(slug, rating, text, own?.version), review => { setOwn(review); setRevision(value => value + 1); }, 'نظر شما ذخیره شد و پس از بررسی مدیر نمایش داده می‌شود.');
  }
  return <section aria-label="نظرات و امتیاز کاربران" dir="rtl" className="mt-9 space-y-4">
    <h2 className="text-xl font-bold text-[#183B56]">نظرات و امتیاز کاربران</h2>
    {!loading && !error && <ReviewSummary data={data} />}
    <p className="text-sm leading-7 text-muted-foreground">این امتیازها تجربهٔ ثبت‌شدهٔ کاربران هستند و تأیید انجام معامله محسوب نمی‌شوند.</p>
    <Feedback error={mutation.error} message={mutation.message} />
    {!user ? <div className={`${panel} space-y-3`}><p className="text-sm">برای ثبت امتیاز و نظر وارد حساب شوید.</p><Button onClick={() => navigate('login', { returnTo: 'business-review', businessSlug: slug, kind })}>ورود برای ثبت نظر</Button></div> : <div className={`${panel} space-y-3`}>
      <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="font-bold">نظر شما</h3><Button type="button" size="sm" variant="outline" disabled={mutation.busy} onClick={() => setRevision(value => value + 1)}>به‌روزرسانی</Button></div>
      {ownError ? <p role="alert" className="text-sm text-red-700">{ownError}</p> : own === undefined ? <p role="status" className="text-sm">در حال دریافت نظر شما…</p> : <>
        {own && <p className="text-sm">وضعیت: {own.status && reviewStatusLabels[own.status]}{own.moderation_note ? ` · ${own.moderation_note}` : ''}</p>}
        {affiliated ? <p className="text-sm text-muted-foreground">مالک و اعضای مجموعه امکان ثبت امتیاز برای مجموعهٔ خود را ندارند.</p> : <form onSubmit={save} className="space-y-3">
          <fieldset disabled={mutation.busy} className="space-y-3"><legend className="mb-2 text-sm">امتیاز شما *</legend><div className="flex flex-wrap gap-2">{[1, 2, 3, 4, 5].map(value => <label key={value} className={`flex cursor-pointer items-center gap-1 rounded-xl border px-3 py-2 text-sm ${rating === value ? 'border-[#b58a50] bg-[#f8f1e7] text-[#183B56]' : ''}`}><input type="radio" name="review-rating" required value={value} checked={rating === value} onChange={() => setRating(value)} />{toPersianNumber(value)}<Star aria-hidden="true" className="size-4 text-[#a97b3d]" /><span className="sr-only">ستاره</span></label>)}</div>
          <label className="grid gap-2 text-sm">متن نظر *<Textarea required minLength={5} maxLength={2000} rows={4} value={text} onChange={event => setText(event.target.value)} /></label></fieldset>
          <p className="text-xs leading-6 text-muted-foreground">هر حساب یک نظر برای این مجموعه دارد. ثبت یا ویرایش نظر به بررسی مدیر نیاز دارد.</p>
          <Button disabled={mutation.busy || !rating}>{mutation.busy ? 'در حال ذخیره…' : own ? 'ذخیره ویرایش نظر' : 'ثبت نظر'}</Button>
        </form>}
        {own && <Button variant="outline" className="text-red-700" disabled={mutation.busy} onClick={() => { if (window.confirm('نظر و امتیاز شما حذف شود؟')) void mutation.run(() => api.remove(slug, own.version!), () => { setOwn(null); setRating(0); setText(''); setPage(1); setRevision(value => value + 1); }, 'نظر شما حذف شد.'); }}>حذف نظر من</Button>}
      </>}
    </div>}
    {error && <p role="alert" className="text-sm text-red-700">{error}<Button variant="outline" size="sm" onClick={() => setRevision(value => value + 1)}>تلاش دوباره</Button></p>}
    {loading ? <p role="status" className="text-sm">در حال دریافت نظرات…</p> : data?.results.length === 0 ? <p className="py-5 text-center text-sm text-muted-foreground">هنوز نظری منتشر نشده است.</p> : data?.results.map(review => <ReviewCard key={review.id} review={review} />)}
    <Pager page={page} data={data} loading={loading} onPage={setPage} />
  </section>;
}

export function BusinessReviewsPanel() {
  const user = useAuth(state => state.currentUser);
  return <ManagedReviews key={`${user?.id}:${user?.businessAccess?.id}`} admin={false} />;
}
export function AdminBusinessReviewsPanel() {
  const user = useAuth(state => state.currentUser);
  return <ManagedReviews key={user?.id} admin />;
}
function ManagedReviews({ admin }: { admin: boolean }) {
  const access = useAuth(state => state.currentUser?.businessAccess);
  const canReply = !admin && Boolean(access?.is_owner || access?.can_manage_listings);
  const [page, setPage] = useState(1), [filter, setFilter] = useState('pending'), [revision, setRevision] = useState(0);
  const [data, setData] = useState<ReviewPage | null>(null), [error, setError] = useState(''), [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState<BusinessReview | null>(null), [text, setText] = useState('');
  const [target, setTarget] = useState<'review' | 'reply'>('review'), [decision, setDecision] = useState<'approved' | 'rejected'>('approved');
  const mutation = useMutation();
  if (useInputsChanged([admin, page, filter, revision])) {
      setLoading(true);
      setError('');
      setData(null);
  }
  useEffect(() => {
    const controller = new AbortController();
    const pending = admin ? api.admin(page, filter, controller.signal) : api.company(page, controller.signal);
    pending.then(result => { if (!controller.signal.aborted) setData(result); })
      .catch(reason => { if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : 'دریافت نظرات انجام نشد.'); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [admin, page, filter, revision]);
  function moderate(review: BusinessReview, subject: 'review' | 'reply', status: 'approved' | 'rejected') { setSelected(review); setTarget(subject); setDecision(status); setText(''); }
  function submit(event: FormEvent) {
    event.preventDefault(); if (!selected) return;
    void mutation.run(() => admin ? api.moderate(selected, target, decision, text) : api.reply(selected, text), () => { setSelected(null); setRevision(value => value + 1); }, admin ? 'وضعیت انتشار به‌روز شد.' : 'پاسخ ذخیره شد و پس از تأیید مدیر نمایش داده می‌شود.');
  }
  return <section aria-label={admin ? 'مدیریت نظرات مجموعه‌ها' : 'نظرات دریافت‌شده مجموعه'} className={`${panel} space-y-4`} dir="rtl">
    <div className="flex flex-wrap justify-between gap-3"><h2 className="text-lg font-bold">{admin ? 'مدیریت نظرات و پاسخ مجموعه‌ها' : 'نظرات و امتیازهای مجموعه'}</h2><Button variant="outline" size="sm" disabled={loading || mutation.busy} onClick={() => setRevision(value => value + 1)}>به‌روزرسانی</Button></div>
    {admin ? <label className="flex flex-wrap items-center gap-2 text-sm">فیلتر بررسی<select aria-label="فیلتر بررسی نظرات" className="h-10 max-w-full rounded-xl border bg-background px-3" value={filter} onChange={event => { setFilter(event.target.value); setPage(1); }}><option value="pending">نظرهای در انتظار بررسی</option><option value="reply_pending">پاسخ‌های در انتظار بررسی</option><option value="approved">نظرهای منتشرشده</option><option value="rejected">نظرهای منتشرنشده</option><option value="all">همه نظرات</option></select></label> : <><p className="text-sm leading-7 text-muted-foreground">نظرهای منتشرشدهٔ کاربران دربارهٔ مجموعهٔ شما. پاسخ‌ها پس از بررسی مدیر عمومی می‌شوند.</p>{!loading && !error && <ReviewSummary data={data} />}</>}
    <Feedback error={error || mutation.error} message={mutation.message} />
    {error && <Button variant="outline" size="sm" onClick={() => setRevision(value => value + 1)}>تلاش دوباره</Button>}
    {loading ? <p role="status" className="text-sm">در حال دریافت نظرات…</p> : data?.results.length === 0 ? <p className="py-6 text-center text-sm text-muted-foreground">نظری برای نمایش وجود ندارد.</p> : data?.results.map(review => <ReviewCard key={`${review.id}:${review.version}`} review={review}>
      {admin && <p className="text-sm font-bold">{review.business_name} · {review.status && reviewStatusLabels[review.status]}</p>}
      {admin && review.moderation_note && <p className="text-sm">یادداشت بررسی نظر: {review.moderation_note}</p>}
      {review.reply && <p className="text-xs text-muted-foreground">وضعیت پاسخ: {review.reply_status && reviewStatusLabels[review.reply_status]}{review.reply_note ? ` · ${review.reply_note}` : ''}</p>}
      <div className="flex flex-wrap gap-2">{admin ? <><Button size="sm" disabled={mutation.busy} onClick={() => moderate(review, 'review', 'approved')}>انتشار نظر</Button><Button size="sm" variant="outline" disabled={mutation.busy} onClick={() => moderate(review, 'review', 'rejected')}>عدم انتشار نظر</Button>{review.reply && review.status === 'approved' && <><Button size="sm" disabled={mutation.busy} onClick={() => moderate(review, 'reply', 'approved')}>انتشار پاسخ</Button><Button size="sm" variant="outline" disabled={mutation.busy} onClick={() => moderate(review, 'reply', 'rejected')}>عدم انتشار پاسخ</Button></>}</> : canReply && <><Button size="sm" disabled={mutation.busy} onClick={() => { setSelected(review); setText(review.reply); }}>{review.reply ? 'ویرایش پاسخ' : 'پاسخ به نظر'}</Button>{review.reply && <Button size="sm" variant="outline" disabled={mutation.busy} onClick={() => { if (window.confirm('پاسخ مجموعه حذف شود؟')) void mutation.run(() => api.removeReply(review), () => setRevision(value => value + 1), 'پاسخ حذف شد.'); }}>حذف پاسخ</Button>}</>}</div>
    </ReviewCard>)}
    <Pager page={page} data={data} loading={loading} onPage={setPage} />
    <Dialog open={Boolean(selected)} onOpenChange={open => { if (!open && !mutation.busy) setSelected(null); }}><DialogContent dir="rtl" className="max-h-[90dvh] overflow-y-auto sm:max-w-xl"><DialogHeader className="ps-7 text-start"><DialogTitle>{admin ? `${decision === 'approved' ? 'انتشار' : 'عدم انتشار'} ${target === 'review' ? 'نظر' : 'پاسخ'}` : 'پاسخ مجموعه'}</DialogTitle><DialogDescription>{admin ? 'پیش از تغییر وضعیت، متن کامل را بررسی کنید.' : 'پاسخ شما پس از بررسی مدیر در صفحه عمومی نمایش داده می‌شود.'}</DialogDescription></DialogHeader><p className="whitespace-pre-wrap rounded-xl bg-muted p-3 text-sm leading-7">{admin && target === 'reply' ? selected?.reply : selected?.text}</p><Feedback error={mutation.error} message="" /><form onSubmit={submit} className="space-y-3"><label className="grid gap-2 text-sm">{admin ? 'یادداشت بررسی' : 'متن پاسخ'}<Textarea rows={5} required={!admin || decision === 'rejected'} minLength={admin ? 1 : 2} maxLength={admin ? 1000 : 2000} value={text} disabled={mutation.busy} onChange={event => setText(event.target.value)} /></label><Button disabled={mutation.busy}>{mutation.busy ? 'در حال ذخیره…' : admin ? 'تأیید تغییر وضعیت' : 'ثبت پاسخ'}</Button></form></DialogContent></Dialog>
  </section>;
}
