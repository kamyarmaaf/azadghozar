'use client';

import { useEffect, useState } from 'react';
import { getAuctionProfile, type AuctionProfile } from '@/lib/auction-api';

export function AuctionReputation({ userId, own = false }: { userId: string | number; own?: boolean }) {
  const [profile, setProfile] = useState<AuctionProfile | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    const controller = new AbortController();
    getAuctionProfile(userId, controller.signal, own).then((result) => {
      if (!controller.signal.aborted) setProfile(result);
    }).catch((reason: unknown) => {
      if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : 'دریافت سابقه انجام نشد.');
    });
    return () => controller.abort();
  }, [userId, own]);

  return (
    <section className="rounded-2xl border bg-white p-5">
      {own ? <h2 className="font-bold">اعتبار در مزایده‌ها</h2> : <h1 className="text-xl font-bold">{profile?.name ?? 'پروفایل مزایده'}</h1>}
      {error ? <p role="alert" className="mt-3 text-sm text-red-700">{error}</p>
        : profile ? <dl className="mt-4 grid grid-cols-2 gap-3">
          <div className="rounded-xl bg-muted p-3"><dt className="text-sm">خرید تأییدشده در مزایده</dt><dd className="mt-1 text-lg font-bold">{profile.purchases.toLocaleString('fa-IR')}</dd></div>
          <div className="rounded-xl bg-muted p-3"><dt className="text-sm">فروش تأییدشده در مزایده</dt><dd className="mt-1 text-lg font-bold">{profile.sales.toLocaleString('fa-IR')}</dd></div>
        </dl> : <p role="status" className="mt-3 text-sm">در حال دریافت سابقه…</p>}
    </section>
  );
}
