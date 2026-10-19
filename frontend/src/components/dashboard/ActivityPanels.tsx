'use client';
import { useEffect, useState } from 'react';
import { useNotifications } from '@/stores/notifications';
import { useAuth } from '@/stores/auth';
import { operations, type Page } from '@/lib/operations-api';
import { type PublicListingSummary } from '@/lib/listing-api';
import { PublicListingCard } from '@/components/vehicle/PublicListingCard';
import { Button } from '@/components/ui/button';

function ErrorMessage({ error }: { error: string }) { return error ? <p role="alert" className="my-3 text-sm text-red-700">{error}</p> : null; }

export function NotificationPanel() {
  const userId = useAuth((state) => state.currentUser?.id);
  return userId ? <NotificationContent key={userId} /> : null;
}

function NotificationContent() {
  const [open, setOpen] = useState(false);
  const { items, nextPage, loading, unreadCount, error, mutatingIds, load, refreshCount, mark, markAll } = useNotifications();
  useEffect(() => {
    void refreshCount();
    const refresh = () => { if (document.visibilityState === 'visible') void refreshCount(); };
    const timer = window.setInterval(refresh, 60_000);
    window.addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('focus', refresh);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [refreshCount]);
  useEffect(() => { if (open) { void load(); void refreshCount(true); } }, [open, load, refreshCount]);
  return <div className="relative">
    <Button variant="outline" aria-expanded={open} onClick={() => setOpen((value) => !value)}>
      اعلان‌ها {unreadCount !== null && unreadCount > 0 && <span aria-label="اعلان خوانده‌نشده" className="rounded-full bg-primary px-2 py-0.5 text-xs text-primary-foreground">{unreadCount.toLocaleString('fa-IR')}</span>}
    </Button>
    {open && <section aria-label="اعلان‌ها" className="absolute z-40 end-0 top-12 w-80 max-w-[85vw] max-h-96 overflow-auto rounded-xl border bg-background p-4 shadow-lg">
      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant="ghost" disabled={loading || Boolean(mutatingIds.length)} onClick={() => { void load(); void refreshCount(true); }}>به‌روزرسانی</Button>
        <Button size="sm" variant="ghost" disabled={!items.some((notice) => !notice.is_read) || Boolean(mutatingIds.length)} onClick={() => void markAll()}>همه را خواندم</Button>
      </div>
      <ErrorMessage error={error} />
      {loading && <p role="status">در حال دریافت…</p>}
      {!loading && !error && !items.length && <p>اعلانی ندارید.</p>}
      {items.map((notice) => <article key={notice.id} className="border-b py-3 text-sm">
        <p className={notice.is_read ? 'text-muted-foreground' : 'font-semibold'}>{notice.title}</p>
        <small>{new Date(notice.created_at).toLocaleString('fa-IR', { timeZone: 'Asia/Tehran' })}</small>
        {!notice.is_read && <Button size="sm" variant="ghost" disabled={Boolean(mutatingIds.length)} onClick={() => void mark(notice.id)}>خواندم</Button>}
      </article>)}
      {nextPage && <Button disabled={loading} onClick={() => void load(false)}>بیشتر</Button>}
    </section>}
  </div>;
}

export function ViewingHistoryPanel() {
  const [items, setItems] = useState<PublicListingSummary[]>([]);
  const [page, setPage] = useState(1);
  const [next, setNext] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    let active = true;
    setLoading(true);
    operations<Page<PublicListingSummary>>(`history/?page=${page}`).then(data => {
      if (active) { setItems(old => page === 1 ? data.results : [...old, ...data.results]); setNext(Boolean(data.next)); setError(''); }
    }).catch(e => active && setError(e.message)).finally(() => active && setLoading(false));
    return () => { active = false; };
  }, [page]);
  async function clear() {
    try { await operations('history/clear/', { method: 'DELETE' }); setItems([]); setNext(false); }
    catch (e) { setError(e instanceof Error ? e.message : 'خطا'); }
  }
  return <section><div className="flex justify-between mb-5"><h2 className="font-bold">آخرین خودروهای مشاهده‌شده</h2><Button variant="outline" disabled={!items.length || loading} onClick={() => void clear()}>پاک کردن تاریخچه</Button></div><ErrorMessage error={error} />{!loading && !items.length && <p>هنوز بازدیدی ثبت نشده است.</p>}<div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">{items.map(item => <PublicListingCard key={item.id} listing={item} />)}</div>{loading && <p role="status">در حال دریافت…</p>}{next && <Button disabled={loading} onClick={() => setPage(p => p + 1)}>بیشتر</Button>}</section>;
}

interface Analytics { days: { day: string; views: number; contacts: number }[]; totals: { views: number; contacts: number } }
export function AnalyticsPanel() {
  const [data, setData] = useState<Analytics | null>(null);
  const [error, setError] = useState('');
  useEffect(() => { let active = true; operations<Analytics>('analytics/').then(d => active && setData(d)).catch(e => active && setError(e.message)); return () => { active = false; }; }, []);
  return <section className="rounded-xl border p-5 mb-6"><h2 className="font-bold">عملکرد ۳۰ روز اخیر</h2><p className="text-sm text-muted-foreground my-2">رویدادها از زمان فعال‌سازی ثبت می‌شوند. تماس، تعداد کلیک کاربران واردشده روی شماره است و به معنی مکالمه انجام‌شده نیست.</p><ErrorMessage error={error} />{data ? <><p className="my-4">بازدید: {data.totals.views.toLocaleString('fa-IR')} · کلیک تماس: {data.totals.contacts.toLocaleString('fa-IR')}</p>{!data.days.length && <p>هنوز رویدادی ثبت نشده است.</p>}<div className="max-h-80 overflow-auto">{data.days.map(d => <div key={d.day} className="flex justify-between gap-3 border-b py-2 text-sm"><span>{new Date(d.day).toLocaleDateString('fa-IR')}</span><span>{d.views.toLocaleString('fa-IR')} بازدید</span><span>{d.contacts.toLocaleString('fa-IR')} کلیک تماس</span></div>)}</div></> : !error && <p role="status">در حال دریافت…</p>}</section>;
}
