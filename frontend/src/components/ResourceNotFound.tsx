'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useClientReady } from '@/hooks/use-browser-value';
import { useInputsChanged } from '@/hooks/use-inputs-changed';
import { AppShell } from '@/components/AppShell';
import { getAccessToken } from '@/lib/api';

// Full document navigation keeps HTTP status handling correct across Next and Django.
export function ResourceNotFound() {
  const [privatePreview, setPrivatePreview] = useState(false);
  const ready = useClientReady();
  if (useInputsChanged([ready]) && ready) {
    // A hidden listing still has a private owner preview. Its API retains all authorization checks.
    // The public document remains 404/noindex; no token is forwarded to the public existence check.
    if (/^\/cars\/[0-9]+\/?$/.test(window.location.pathname) && getAccessToken()) setPrivatePreview(true);
  }
  if (privatePreview) return <AppShell />;
  return <main dir="rtl" className="mx-auto flex min-h-[75svh] max-w-2xl items-center px-5 py-14">
    <section className="w-full rounded-3xl border border-[#e6e0d8] bg-white p-6 text-center sm:p-10">
      <p className="mb-3 text-5xl font-bold text-[#b3986c]">۴۰۴</p>
      <h1 className="text-2xl font-bold text-[#183b56]">صفحه پیدا نشد</h1>
      <p className="mt-4 text-sm leading-8 text-muted-foreground">این آدرس وجود ندارد یا اطلاعات آن برای نمایش عمومی در دسترس نیست.</p>
      <div className="mt-7 flex flex-wrap justify-center gap-3"><Link prefetch={false} className="rounded-xl bg-[#183b56] px-5 py-3 text-sm text-white" href="/" onNavigate={event => { event.preventDefault(); window.location.assign(new URL('/', window.location.origin).href); }}>صفحه اصلی</Link><Link prefetch={false} className="rounded-xl border px-5 py-3 text-sm text-[#183b56]" href="/cars" onNavigate={event => { event.preventDefault(); window.location.assign(new URL('/cars', window.location.origin).href); }}>مشاهده خودروها</Link></div>
    </section>
  </main>;
}
