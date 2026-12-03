'use client';
import { useInputsChanged } from '@/hooks/use-inputs-changed';
import { useFavoriteStatuses } from '@/hooks/use-favorite-page';

import { useEffect, useRef, useState } from 'react';
import { useNotifications, type Notice } from '@/stores/notifications';
import { useAuth } from '@/stores/auth';
import { buildPageUrl } from '@/lib/routes';
import { ApiError } from '@/lib/api';
import { operations, type Page } from '@/lib/operations-api';
import { type PublicListingSummary } from '@/lib/listing-api';
import { PublicListingCard } from '@/components/vehicle/PublicListingCard';
import { Button } from '@/components/ui/button';
import { Popover, PopoverTrigger, PopoverContent } from '@/components/ui/popover';
import { NotificationDetailsDialog } from '@/components/dashboard/NotificationDetailsDialog';

function ErrorMessage({ error }: { error: string }) { return error ? <p role="alert" className="my-3 text-sm text-red-700">{error}</p> : null; }

export function NotificationPanel() {
  const userId = useAuth((state) => state.currentUser?.id);
  return userId ? <NotificationContent key={userId} /> : null;
}

export function useNotificationCount() {
  const userId = useAuth((state) => state.currentUser?.id);
  const unreadCount = useNotifications(state => state.unreadCount);
  const refreshCount = useNotifications(state => state.refreshCount);
  const cancelRequests = useNotifications(state => state.cancelRequests);
  useEffect(() => {
    if (!userId) return;
    void refreshCount();
    const refresh = () => { if (document.visibilityState === 'visible') void refreshCount(); };
    const timer = window.setInterval(refresh, 60_000);
    window.addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      cancelRequests();
      window.clearInterval(timer);
      window.removeEventListener('focus', refresh);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [userId, refreshCount, cancelRequests]);
  return unreadCount;
}

function NotificationContent() {
  const [open, setOpen] = useState(false);
  const unreadCount = useNotificationCount();
  return <Popover open={open} onOpenChange={setOpen}>
    <PopoverTrigger asChild><Button variant="outline" aria-expanded={open}>
      اعلان‌ها {unreadCount !== null && unreadCount > 0 && <span aria-label="اعلان خوانده‌نشده" className="rounded-full bg-primary px-2 py-0.5 text-xs text-primary-foreground">{unreadCount.toLocaleString('fa-IR')}</span>}
    </Button></PopoverTrigger>
    <PopoverContent role="region" aria-label="اعلان‌ها" dir="rtl" align="end" sideOffset={8} collisionPadding={16} className="z-40 w-80 max-w-[85vw] max-h-[min(24rem,var(--radix-popover-content-available-height))] overflow-auto rounded-xl border bg-background p-4 shadow-lg motion-reduce:animate-none">
      {open && <NotificationList />}
    </PopoverContent>
  </Popover>;
}

export function NotificationList() {
  const userId = useAuth((state) => state.currentUser?.id);
  return userId ? <NotificationListContent key={userId} /> : null;
}

function NotificationListContent() {
  const [selectedNotice, setSelectedNotice] = useState<Notice | null>(null);
  const userId = useAuth((state) => state.currentUser?.id);
  const { items, page, nextPage, previousPage, loading, error, mutatingIds, load, refreshCount, mark, markAll, cancelList } = useNotifications();
  useEffect(() => {
    void load();
    void refreshCount();
    return () => cancelList();
  }, [load, refreshCount, cancelList]);
  return <>
      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant="ghost" disabled={loading || Boolean(mutatingIds.length)} onClick={() => { void load(page); void refreshCount(true); }}>به‌روزرسانی</Button>
        <Button size="sm" variant="ghost" disabled={loading || !items.some((notice) => !notice.is_read) || Boolean(mutatingIds.length)} onClick={() => void markAll()}>خواندن این صفحه و قدیمی‌ترها</Button>
      </div>
      <ErrorMessage error={error} />
      {loading && <p role="status">در حال دریافت…</p>}
      {!loading && !error && !items.length && <p>اعلانی ندارید.</p>}
      {items.map((notice) => <article key={notice.id} className="border-b py-3 text-sm">
        <button type="button" className="block w-full rounded-lg p-2 text-start transition-colors hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
          onClick={() => {
            setSelectedNotice(notice);
            if (!notice.is_read && !loading && !mutatingIds.length) void mark(notice.id);
          }}>
          <span className={`block break-words whitespace-pre-wrap ${notice.is_read ? 'text-muted-foreground' : 'font-semibold'}`}>{notice.title}</span>
          <span className="mt-1 block text-xs font-medium text-[#183B56]">مشاهده جزئیات</span>
        </button>
        <small>{new Date(notice.created_at).toLocaleString('fa-IR', { timeZone: 'Asia/Tehran' })}</small>
        {notice.auction_id && <a className="ms-3 font-semibold text-primary underline" href={buildPageUrl('auction-detail', { auctionId: notice.auction_id })}>مشاهدهٔ مزایده</a>}
        {!notice.is_read && <Button size="sm" variant="ghost" disabled={loading || Boolean(mutatingIds.length)} onClick={() => void mark(notice.id)}>خواندم</Button>}
      </article>)}
      {error && <Button size="sm" variant="outline" disabled={loading || Boolean(mutatingIds.length)} onClick={() => void load(page)}>تلاش دوباره</Button>}
      <nav aria-label="صفحه‌بندی اعلان‌ها" className="mt-3 flex flex-wrap items-center justify-between gap-2">
        <Button size="sm" variant="outline" disabled={!previousPage || loading || Boolean(mutatingIds.length)} onClick={() => previousPage && void load(previousPage)}>قبلی</Button>
        <span className="text-xs" aria-live="polite">صفحه {page.toLocaleString('fa-IR')}</span>
        <Button size="sm" variant="outline" disabled={!nextPage || loading || Boolean(mutatingIds.length)} onClick={() => nextPage && void load(nextPage)}>بعدی</Button>
      </nav>
      {selectedNotice && userId && <NotificationDetailsDialog key={`${userId}:${selectedNotice.id}`} notice={selectedNotice} onClose={() => setSelectedNotice(null)} />}
  </>;
}

export function ViewingHistoryPanel() {
  const userId = useAuth(state => state.currentUser?.id);
  return userId ? <ViewingHistoryContent key={userId} /> : null;
}

function ViewingHistoryContent() {
  const [items, setItems] = useState<PublicListingSummary[]>([]);
  useFavoriteStatuses(items.map(item => item.id));
  const [page, setPage] = useState(1);
  const [next, setNext] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [clearing, setClearing] = useState(false);
  const [revision, setRevision] = useState(0);
  const clearController = useRef<AbortController | null>(null);
  useEffect(() => () => { clearController.current?.abort(); }, []);
  if (useInputsChanged([page, revision])) {
      setLoading(true);
      setError('');
  }
  useEffect(() => {
    const controller = new AbortController();


    void operations<Page<PublicListingSummary>>(`history/?page=${page}`, { signal: controller.signal }).then(data => {
      if (!controller.signal.aborted) { setItems(data.results); setNext(Boolean(data.next)); }
    }).catch(failure => {
      if (controller.signal.aborted) return;
      if (failure instanceof ApiError && failure.status === 404 && page > 1) setPage(current => current - 1);
      else setError(failure instanceof Error ? failure.message : 'دریافت تاریخچه انجام نشد.');
    }).finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [page, revision]);
  function changePage(value: number) {
    setItems([]); setLoading(true); setPage(value);
  }
  async function clear() {
    if (clearController.current || loading) return;
    const controller = new AbortController();
    clearController.current = controller;
    setClearing(true); setError('');
    try {
      await operations('history/clear/', { method: 'DELETE', signal: controller.signal });
      if (!controller.signal.aborted) {
        setItems([]); setNext(false); setPage(1); setRevision(value => value + 1);
      }
    } catch (failure) {
      if (!controller.signal.aborted) setError(failure instanceof Error ? failure.message : 'پاک کردن تاریخچه انجام نشد.');
    } finally {
      clearController.current = null;
      if (!controller.signal.aborted) setClearing(false);
    }
  }
  return <section aria-label="تاریخچه بازدید">
    <div className="mb-5 flex flex-wrap items-center justify-between gap-3"><h2 className="font-bold">آخرین خودروهای مشاهده‌شده</h2><Button variant="outline" disabled={!items.length || loading || clearing} onClick={() => void clear()}>{clearing ? 'در حال پاک کردن…' : 'پاک کردن تاریخچه'}</Button></div>
    <ErrorMessage error={error} />
    {error && <Button variant="outline" disabled={loading || clearing} onClick={() => setRevision(value => value + 1)}>تلاش دوباره</Button>}
    {!loading && !error && !items.length && <p>هنوز بازدیدی ثبت نشده است.</p>}
    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">{!loading && items.map(item => <PublicListingCard key={item.id} listing={item} />)}</div>
    {loading && <p role="status">در حال دریافت…</p>}
    <nav aria-label="صفحه‌بندی تاریخچه" className="mt-4 flex flex-wrap items-center justify-between gap-3">
      <Button variant="outline" disabled={page === 1 || loading || clearing} onClick={() => changePage(page - 1)}>قبلی</Button>
      <span className="text-sm" aria-live="polite">صفحه {page.toLocaleString('fa-IR')}</span>
      <Button variant="outline" disabled={!next || loading || clearing || Boolean(error)} onClick={() => changePage(page + 1)}>بعدی</Button>
    </nav>
  </section>;
}

interface Analytics { days: { day: string; views: number; contacts: number }[]; totals: { views: number; contacts: number } }
export function AnalyticsPanel() {
  const [data, setData] = useState<Analytics | null>(null);
  const [error, setError] = useState('');
  useEffect(() => { let active = true; operations<Analytics>('analytics/').then(d => active && setData(d)).catch(e => active && setError(e.message)); return () => { active = false; }; }, []);
  return <section className="rounded-xl border p-5 mb-6"><h2 className="font-bold">عملکرد ۳۰ روز اخیر</h2><p className="text-sm text-muted-foreground my-2">رویدادها از زمان فعال‌سازی ثبت می‌شوند. تماس، تعداد کلیک کاربران واردشده روی شماره است و به معنی مکالمه انجام‌شده نیست.</p><ErrorMessage error={error} />{data ? <><p className="my-4">بازدید: {data.totals.views.toLocaleString('fa-IR')} · کلیک تماس: {data.totals.contacts.toLocaleString('fa-IR')}</p>{!data.days.length && <p>هنوز رویدادی ثبت نشده است.</p>}<div className="max-h-80 overflow-auto">{data.days.map(d => <div key={d.day} className="flex justify-between gap-3 border-b py-2 text-sm"><span>{new Date(d.day).toLocaleDateString('fa-IR')}</span><span>{d.views.toLocaleString('fa-IR')} بازدید</span><span>{d.contacts.toLocaleString('fa-IR')} کلیک تماس</span></div>)}</div></> : !error && <p role="status">در حال دریافت…</p>}</section>;
}
