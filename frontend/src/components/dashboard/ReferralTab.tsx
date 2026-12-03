'use client';

import { useInputsChanged } from '@/hooks/use-inputs-changed';
import { useEffect, useState } from 'react';
import { useAuth } from '@/stores/auth';
import { toPersianNumber } from '@/lib/utils';
import { buildPageUrl } from '@/lib/routes';
import { fetchReferralPointsPage, type ReferralPointsPage } from '@/lib/account-api';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Copy, Check, Share2, Users, Star, Loader2 } from 'lucide-react';
import { PointRewardsPanel } from '@/components/dashboard/PointRewardsPanel';

export function ReferralTab() {
  const user = useAuth(state => state.currentUser);
  return user ? <ReferralContents key={user.id} /> : null;
}
function ReferralContents() {
  const currentUser = useAuth(state => state.currentUser);
  const [data, setData] = useState<ReferralPointsPage | null>(null);
  const [dataUserId, setDataUserId] = useState<number | null>(null);
  const [cursor, setCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [copyError, setCopyError] = useState('');
  const [copied, setCopied] = useState('');
  const [retry, setRetry] = useState(0);
  const userId = currentUser?.id;
  if (useInputsChanged([userId, cursor, retry])) {
      if (!(!userId)) {
          setLoading(true);
          setError('');
      }
  }
  useEffect(() => {
    if (!userId) return;
    const controller = new AbortController();

    fetchReferralPointsPage(cursor, controller.signal).then(result => {
      if (!controller.signal.aborted) { setData(result); setDataUserId(userId); }
    }).catch(failure => {
      if (!controller.signal.aborted) setError(failure instanceof Error ? failure.message : 'دریافت امتیازها انجام نشد.');
    }).finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [userId, cursor, retry]);
  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(''), 2000);
    return () => window.clearTimeout(timer);
  }, [copied]);
  if (!currentUser) return null;
  const referralCode = dataUserId === userId ? data?.referral_code ?? '' : '';
  const link = referralCode ? `${typeof window !== 'undefined' ? window.location.origin : ''}${buildPageUrl('register', { referralCode })}` : '';
  async function copy(value: string, label: string) {
    try { await navigator.clipboard.writeText(value); setCopied(label); setCopyError(''); }
    catch { setCopyError('کپی خودکار ممکن نشد؛ کد دعوت را به‌صورت دستی کپی کنید.'); }
  }
  async function share() {
    if (!navigator.share) { await copy(link, 'link'); return; }
    try { await navigator.share({ title: 'دعوت به آزادگذر', text: 'با کد دعوت من در آزادگذر ثبت‌نام کن و پس از تأیید موبایل امتیاز دعوت بگیر.', url: link }); }
    catch (failure) { if (!(failure instanceof Error && failure.name === 'AbortError')) setCopyError('اشتراک‌گذاری انجام نشد؛ می‌توانید لینک را کپی کنید.'); }
  }
  return <div className="space-y-6" dir="rtl">
    <Card className="overflow-hidden">
      <CardContent className="bg-brand px-5 py-8 text-center text-white space-y-5">
        <h2 className="font-bold text-lg">دوستانتان را به آزادگذر دعوت کنید</h2>
        <p className="text-sm leading-7 text-white/80">کد اختصاصی شما برای ثبت‌نام دوستانتان</p>
        {referralCode && <p dir="ltr" className="select-all text-3xl font-bold tracking-widest break-all">{referralCode}</p>}
        <div className="flex flex-wrap justify-center gap-2">
          <Button variant="outline" className="text-brand" disabled={!referralCode} onClick={() => void copy(referralCode, 'code')}>{copied === 'code' ? <Check size={16} /> : <Copy size={16} />}کپی کد</Button>
          <Button variant="outline" className="text-brand" disabled={!link} onClick={() => void copy(link, 'link')}>{copied === 'link' ? 'لینک کپی شد' : 'کپی لینک دعوت'}</Button>
          <Button variant="outline" className="text-brand" disabled={!link} onClick={() => void share()}><Share2 size={16} />اشتراک‌گذاری</Button>
        </div>
        {copyError && <p role="alert" className="text-sm">{copyError}</p>}
      </CardContent>
    </Card>
    {loading && <p role="status" className="flex items-center gap-2 text-sm"><Loader2 size={16} className="animate-spin" />در حال دریافت امتیازها...</p>}
    {error && <div role="alert" className="rounded-xl border p-4 text-sm text-red-700">{error}<Button variant="outline" size="sm" className="mr-2" onClick={() => setRetry(value => value + 1)}>تلاش دوباره</Button></div>}
    {data && dataUserId === userId && <>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <Card><CardContent className="p-5 flex items-center gap-4"><Star className="text-gold" /><div><p className="text-2xl font-bold">{toPersianNumber(data.balance)}</p><p className="text-sm text-muted-foreground">موجودی امتیاز</p></div></CardContent></Card>
        <Card><CardContent className="p-5 flex items-center gap-4"><Users className="text-brand" /><div><p className="text-2xl font-bold">{toPersianNumber(data.referral_count)}</p><p className="text-sm text-muted-foreground">دعوت موفق</p></div></CardContent></Card>
      </div>
      <Card><CardHeader><CardTitle className="text-base">راه‌های دریافت امتیاز</CardTitle></CardHeader><CardContent className="space-y-2 text-sm leading-7">
        <p>پس از ثبت‌نام کاربر جدید با کد دعوت و تأیید موبایل، دعوت‌کننده {toPersianNumber(data.inviter_points)} امتیاز و کاربر جدید {toPersianNumber(data.invitee_points)} امتیاز دریافت می‌کنند.</p>
        <dl className="divide-y">
          {([
            ['تکمیل اولیهٔ پروفایل پس از تأیید موبایل', data.profile_completion_points],
            ['خرید خودرو در مزایده پس از تأیید معامله توسط مدیر', data.auction_purchase_points],
            ['فروش خودرو در مزایده پس از تأیید معامله توسط مدیر', data.auction_sale_points],
          ] as const).filter(([, points]) => points > 0).map(([label, points]) => (
            <div key={label} className="flex justify-between gap-3 py-2">
              <dt>{label}</dt><dd className="shrink-0 font-medium">{toPersianNumber(points)} امتیاز</dd>
            </div>
          ))}
        </dl>
        <p className="text-muted-foreground">امتیاز هر فعالیت به‌صورت خودکار و یک‌بار ثبت می‌شود.</p>
        <p className="text-muted-foreground">امتیازها را می‌توانید برای مزایای فعال‌شده توسط مدیر استفاده کنید. امتیاز، وجه نقد یا اعتبار قابل‌برداشت نیست.</p>
        {(currentUser.referralCredit > 0 || currentUser.referralEarnings > 0) && <p className="text-muted-foreground">اعتبارهای قبلی حذف نشده‌اند؛ این بخش فقط امتیازهای جدید را نمایش می‌دهد.</p>}
      </CardContent></Card>
      <PointRewardsPanel onRedeemed={() => { setCursor(null); setRetry(value => value + 1); }} />
      <Card><CardHeader><CardTitle className="text-base">تاریخچه امتیازها</CardTitle></CardHeader><CardContent>
        {!data.results.length && !loading && <p className="py-4 text-sm text-muted-foreground">هنوز امتیازی ثبت نشده است.</p>}
        <ul className="divide-y">{data.results.map(entry => <li key={entry.id} className="flex flex-wrap justify-between items-center gap-3 py-4"><div><p className="text-sm font-medium">{entry.reason_label}</p><time dateTime={entry.created_at} className="text-xs text-muted-foreground">{new Intl.DateTimeFormat('fa-IR').format(new Date(entry.created_at))}</time></div><span className="rounded-full bg-muted px-3 py-1 text-sm">{toPersianNumber(entry.points)} امتیاز</span></li>)}</ul>
        <nav aria-label="صفحه‌بندی تاریخچه امتیاز" className="mt-4 flex justify-center gap-3"><Button variant="outline" disabled={loading || !data.previous} onClick={() => setCursor(data.previous)}>قبلی</Button><Button variant="outline" disabled={loading || !data.next} onClick={() => setCursor(data.next)}>بعدی</Button></nav>
      </CardContent></Card>
    </>}
  </div>;
}
