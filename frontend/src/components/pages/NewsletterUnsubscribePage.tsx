"use client";
import { useState } from 'react';
import Link from 'next/link';
import { useBrowserValue } from '@/hooks/use-browser-value';
import { apiRequest } from '@/lib/api';
import { Button } from '@/components/ui/button';
export function NewsletterUnsubscribePage() {
  const token = useBrowserValue<string | null>(() => new URLSearchParams(window.location.search).get('token') || '', null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState('');
  const valid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(token || '');
  async function unsubscribe() {
    if (busy || !valid) return;
    setBusy(true); setError('');
    try { await apiRequest(`/operations/newsletter/unsubscribe/${token}/`, { method: 'POST' }); setDone(true); }
    catch (failure) { setError(failure instanceof Error ? failure.message : 'لغو عضویت انجام نشد.'); }
    finally { setBusy(false); }
  }
  return <main className="min-h-screen grid place-items-center p-5"><section className="w-full max-w-lg rounded-2xl border bg-white p-6 space-y-5">
    <h1 className="text-xl font-bold">لغو عضویت خبرنامه آزادگذر</h1>
    {token === null ? <p role="status">در حال بررسی لینک...</p> : !valid ? <p role="alert">لینک لغو عضویت معتبر نیست.</p> : done ? <p role="status">عضویت خبرنامه لغو شد.</p> : <>
      <p>با تأیید شما، ارسال خبرنامه به این آدرس ایمیل متوقف می‌شود.</p>
      <Button disabled={busy} onClick={() => void unsubscribe()}>{busy ? 'در حال ثبت...' : 'تأیید لغو عضویت'}</Button></>}
    {error && <p role="alert" className="text-red-700">{error}</p>}
    <Link prefetch={false} href="/" onNavigate={event => { event.preventDefault(); window.location.assign(new URL('/', window.location.origin).href); }} className="block text-sm underline">بازگشت به خانه</Link>
  </section></main>;
}
