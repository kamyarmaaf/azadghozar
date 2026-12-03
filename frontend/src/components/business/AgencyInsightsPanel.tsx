'use client';
import { useEffect, useState } from 'react';
import { useInputsChanged } from '@/hooks/use-inputs-changed';
import { apiRequest } from '@/lib/api';
import { toPersianNumber } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { GalleryBoostButton } from './GalleryPlanPanel';

interface Insights { since: string; until: string; views: number; contacts: number; previous_views: number; previous_contacts: number; enough_data: boolean; sample_size: number; suggestions: { id: number; brand_name: string; model_name: string; view_count: number }[] }
export function AgencyInsightsPanel() {
  const [data, setData] = useState<Insights | null>(null);
  const [error, setError] = useState('');
  const [revision, setRevision] = useState(0);
  if (useInputsChanged([revision])) {
    setData(null);
    setError('');
  }
  useEffect(() => {
    const controller = new AbortController();
    apiRequest<Insights>('/businesses/me/agency-insights/', { authenticated: true, signal: controller.signal })
      .then(value => { if (!controller.signal.aborted) setData(value); })
      .catch(e => { if (!controller.signal.aborted) setError(e instanceof Error ? e.message : 'دریافت گزارش عملکرد نمایندگی انجام نشد.'); });
    return () => controller.abort();
  }, [revision]);
  return <section className="mb-6 space-y-4 rounded-2xl border bg-white p-5"><h2 className="font-bold text-[#183B56]">گزارش عملکرد نمایندگی</h2>
    {error && <div role="alert" className="flex flex-wrap items-center gap-3 text-sm text-red-700"><span>{error}</span><Button type="button" variant="outline" size="sm" onClick={() => setRevision(value => value + 1)}>تلاش دوباره برای دریافت گزارش عملکرد</Button></div>}{!data && !error && <p role="status">در حال دریافت رویدادهای ثبت‌شده…</p>}
    {data && <><p className="text-xs text-muted-foreground">۳۰ روز اخیر تا {new Date(data.until).toLocaleDateString('fa-IR')}؛ مقایسه با ۳۰ روز قبل. آمار مربوط به رویدادهای ثبت‌شده سامانه است و تعداد خریداران یکتا یا معاملات را نشان نمی‌دهد.</p><dl className="grid gap-3 sm:grid-cols-2">
      <div><dt>رویداد بازدید در ۳۰ روز اخیر</dt><dd className="text-2xl font-bold">{toPersianNumber(data.views)}</dd><p className="text-xs">دوره قبل: {toPersianNumber(data.previous_views)}</p></div>
      <div><dt>رویداد تماس در ۳۰ روز اخیر</dt><dd className="text-2xl font-bold">{toPersianNumber(data.contacts)}</dd><p className="text-xs">دوره قبل: {toPersianNumber(data.previous_contacts)}</p></div>
    </dl><h3 className="font-semibold">پیشنهاد بوست برای آگهی کم‌بازدید</h3><p className="text-xs leading-6 text-muted-foreground">مقایسه حداکثر ۲۰۰ آگهی فعال همین نمایندگی که ۱۵ روز از انتشارشان گذشته است؛ با حداقل ۵ آگهی و مجموع ۱۰۰ بازدید. پیشنهاد برای آگهی‌های زیر نصف میانهٔ بازدید این گروه است؛ بوست فقط با تصمیم شما انجام می‌شود.</p>
    {!data.enough_data ? <p className="text-sm">هنوز دادهٔ کافی برای پیشنهاد وجود ندارد.</p> : !data.suggestions.length ? <p className="text-sm">در این بررسی، آگهی واجد شرط پیشنهاد پیدا نشد.</p> : <ul className="divide-y">{data.suggestions.map(item => <li key={item.id} className="flex flex-wrap items-center justify-between gap-3 py-3"><div><p>{item.brand_name} {item.model_name}</p><p className="text-xs">بازدید ثبت‌شده آگهی: {toPersianNumber(item.view_count)}</p></div><GalleryBoostButton id={item.id} active publishedAt={null} /></li>)}</ul>}</>}
  </section>;
}
