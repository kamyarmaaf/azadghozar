'use client';
import { useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { fetchJobsSnapshot, type JobsSnapshot } from '@/lib/jobs-monitor-api';
import { toPersianNumber } from '@/lib/utils';
import { useNavigation } from '@/stores/navigation';

const dateFormat = new Intl.DateTimeFormat('fa-IR', { dateStyle: 'medium', timeStyle: 'medium', timeZone: 'Asia/Tehran' });
const date = (value: string | null) => value ? dateFormat.format(new Date(value)) : 'ثبت نشده';
const age = (seconds: number | null) => seconds === null ? '—' : seconds < 60 ? `${toPersianNumber(seconds)} ثانیه` : `${toPersianNumber(Math.floor(seconds / 60))} دقیقه`;
const cronLabels = { missing: 'هنوز اجرایی ثبت نشده', invalid: 'فایل وضعیت قابل خواندن نیست', stale: 'اجرای اخیر به‌روز نیست', running: 'در حال اجرا', failed: 'آخرین اجرا خطا داشته', ok: 'اجرای اخیر ثبت شده', not_required: 'در این محیط استفاده نمی‌شود' };
const stateLabels = { attention: 'نیازمند بررسی', disabled: 'ارسال غیرفعال', pending: 'در انتظار پردازش', ok: 'مورد بازی باقی نمانده' };
const destinations: Record<string, string> = { broadcast: 'broadcasts', finalize_auctions: 'auctions', expire_listings: 'listings', newsletter: 'newsletter', support_sms: 'support' };
const card = 'min-w-0 rounded-2xl border border-[#302218]/10 bg-[#fffefc] p-5';

export function AdminJobsMonitorPanel() {
  const [data, setData] = useState<JobsSnapshot | null>(null), [loading, setLoading] = useState(true), [error, setError] = useState(''), [revision, setRevision] = useState(0);
  const navigate = useNavigation(s => s.navigateTo);
  useEffect(() => {
    let disposed = false, timer: ReturnType<typeof setTimeout> | undefined, controller: AbortController | undefined;
    const cancel = () => { clearTimeout(timer); controller?.abort(); };
    const load = async () => {
      cancel(); if (disposed || document.hidden) return;
      const request = new AbortController(); controller = request;
      setLoading(true); setError('');
      try { const value = await fetchJobsSnapshot(request.signal); if (!disposed && !request.signal.aborted) setData(value); }
      catch (failure) { if (!disposed && !request.signal.aborted) setError(failure instanceof Error ? failure.message : 'دریافت وضعیت انجام نشد.'); }
      finally { if (!disposed && !request.signal.aborted) { setLoading(false); timer = setTimeout(load, 30000); } }
    };
    const visibility = () => { cancel(); if (document.hidden) setLoading(false); else void load(); };
    void load(); document.addEventListener('visibilitychange', visibility);
    return () => { disposed = true; cancel(); document.removeEventListener('visibilitychange', visibility); };
  }, [revision]);
  return <section aria-label="پایش کارهای پس‌زمینه" className="min-w-0 space-y-5" dir="rtl">
    <div className={card}><div className="flex flex-wrap items-center justify-between gap-3"><h2 className="text-lg font-bold">وضعیت پردازش‌های خودکار</h2><Button variant="outline" disabled={loading} onClick={() => setRevision(value => value + 1)}><RefreshCw className="size-4" />به‌روزرسانی</Button></div>
      <p className="mt-3 text-sm leading-7 text-muted-foreground">به‌روزرسانی هر ۳۰ ثانیه، فقط هنگام مشاهدهٔ این بخش. این صفحه کاری را اجرا یا پیامی را دوباره ارسال نمی‌کند.</p>
      {loading && <p role="status" className="mt-3 text-sm">در حال دریافت وضعیت…</p>}
      {error && <p role="alert" className="mt-3 text-sm text-red-700">{error} {data && 'اطلاعات زیر مربوط به آخرین دریافت موفق است.'}</p>}
      {data && <><p className="mt-3 text-xs text-muted-foreground">زمان دریافت اطلاعات به وقت تهران: <time dateTime={data.collected_at}>{date(data.collected_at)}</time></p><p className={`mt-3 text-sm font-bold ${data.status === 'attention' ? 'text-amber-800' : 'text-emerald-700'}`}>{data.status === 'attention' ? 'مواردی نیازمند بررسی هستند.' : 'در این بررسی مورد هشداردهنده‌ای پیدا نشد.'}</p></>}
    </div>
    {data && <>
      <div className={`${card} space-y-3`}><h3 className="font-bold">پردازشگر: {data.mode === 'cron' ? 'Cron هاست' : data.mode === 'celery' ? 'Celery / Worker' : 'غیرفعال'}</h3>
        {data.mode === 'cron' ? <><p className={`text-sm ${['ok', 'running'].includes(data.cron.status) ? 'text-emerald-700' : 'text-amber-800'}`}>{cronLabels[data.cron.status]}</p>
          <dl className="grid gap-3 text-sm sm:grid-cols-2"><div><dt className="text-muted-foreground">شروع آخرین اجرا</dt><dd>{date(data.cron.started_at)}</dd></div><div><dt className="text-muted-foreground">پایان آخرین اجرا</dt><dd>{date(data.cron.finished_at)}</dd></div><div><dt className="text-muted-foreground">زمان گذشته از آخرین ثبت</dt><dd>{age(data.cron.age_seconds)}</dd></div></dl>
          {data.cron.errors.length > 0 && <p role="alert" className="text-sm text-red-700">دسته‌های خطادار: {data.cron.errors.map(key => data.queues.find(queue => queue.key === key)?.title || key).join('، ')}</p>}
          {data.cron.budget_exhausted && <p className="text-sm text-amber-800">زمان این نوبت تمام شده است؛ باقی کارها باید در نوبت بعد پردازش شوند.</p>}
          <p className="text-xs leading-6 text-muted-foreground">ثبت اجرا با تأخیر بیش از {age(data.warning_after_seconds)} نیازمند بررسی Cron است. ثبت اجرای موفق، به‌تنهایی به معنی تحویل همهٔ پیام‌ها نیست.</p></>
        : <p className="text-sm leading-7">{data.mode === 'celery' ? `در این محیط Cron استفاده نمی‌شود. ${data.worker_responding ? 'Worker به بررسی پاسخ داد.' : 'پاسخی از Worker در مهلت بررسی دریافت نشد.'}` : 'پردازشگر خودکار فعال نیست؛ تنظیمات محیط را بررسی کنید.'}</p>}
      </div>
      <div className="grid min-w-0 gap-4 md:grid-cols-2 xl:grid-cols-3">{data.queues.map(queue => <article aria-label={queue.title} key={queue.key} className={`${card} space-y-4`}>
        <div className="flex flex-wrap items-start justify-between gap-2"><h3 className="font-bold">{queue.title}</h3><span className={`rounded-full px-2 py-1 text-xs ${queue.state === 'attention' ? 'bg-amber-100 text-amber-900' : queue.state === 'ok' ? 'bg-emerald-50 text-emerald-800' : 'bg-stone-100 text-stone-700'}`}>{stateLabels[queue.state]}</span></div>
        <dl className="grid grid-cols-2 gap-3 text-sm">{[['باز / در صف', queue.pending], ['قدیمی در صف', queue.overdue], ['ناموفق / متوقف', queue.failed], ['نیازمند بررسی نتیجه', queue.uncertain]].map(([label, value]) => <div key={label}><dt className="text-xs text-muted-foreground">{label}</dt><dd className="mt-1 text-xl font-bold">{toPersianNumber(value)}</dd></div>)}</dl>
        <p className="text-xs leading-6 text-muted-foreground">قدیمی‌ترین مورد باز: {date(queue.oldest_at)} · {age(queue.oldest_age_seconds)}</p>
        {destinations[queue.key] && <Button variant="outline" size="sm" onClick={() => navigate('admin-dashboard', { section: destinations[queue.key] })}>بررسی در بخش مربوط</Button>}
      </article>)}</div>
      <p className="text-xs leading-7 text-muted-foreground">«قدیمی در صف» یعنی موردی که بیش از {age(data.warning_after_seconds)} از ایجاد یا سررسید آن گذشته و هنوز تمام نشده است؛ الزاماً به معنی توقف پردازش نیست. تعداد خبرنامه‌ها و اعلان‌ها، تعداد کارهای ارسال است و تعداد گیرندگان را نشان نمی‌دهد. نتیجهٔ نامشخص ارسال ایمیل یا پیامک باید بررسی شود و خودکار دوباره ارسال نمی‌شود.</p>
    </>}
  </section>;
}
