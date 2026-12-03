'use client';

import { useInputsChanged } from '@/hooks/use-inputs-changed';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { auctionMoney } from '@/lib/auction-api';
import { normalizeAuthDigits } from '@/lib/auth-input';
import { walletApi, type TopUp } from '@/lib/wallet-api';
import { useAuth } from '@/stores/auth';
import { useNavigation } from '@/stores/navigation';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';

const labels = { pending: 'در انتظار', succeeded: 'موفق', cancelled: 'لغو شده', expired: 'منقضی شده' };

export function WalletPage() {
  const user = useAuth((state) => state.currentUser);
  const hydrated = useAuth((state) => state._hasHydrated);
  const navigate = useNavigation((state) => state.navigateTo);
  const pageData = useNavigation((state) => state.pageData);
  const [wallet, setWallet] = useState<Awaited<ReturnType<typeof walletApi.get>> | null>(null);
  const [amount, setAmount] = useState('');
  const [provider, setProvider] = useState('');
  const [checkout, setCheckout] = useState<TopUp | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [revision, setRevision] = useState(0);
  const request = useRef<{ key: string; id: string } | null>(null);
  if (useInputsChanged([pageData?.amount])) {
      const required = Number(pageData?.amount);
      if (Number.isInteger(required) && required >= 1000 && required <= 100000000)
          setAmount(String(required));
  }

  useEffect(() => {
    if (!user) return;
    const controller = new AbortController();
    walletApi.get(controller.signal)
      .then((data) => { if (!controller.signal.aborted) setWallet(data); })
      .catch((reason) => { if (!controller.signal.aborted) setError(reason.message); });
    return () => controller.abort();
  }, [user, revision]);

  async function start(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const value = Number(amount);
    if (!Number.isInteger(value) || value < 1000 || value > 100000000) {
      setError('مبلغ شارژ آزمایشی باید بین ۱٬۰۰۰ و ۱۰۰٬۰۰۰٬۰۰۰ تومان باشد.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const key = provider + ':' + value;
      if (request.current?.key !== key) request.current = { key, id: crypto.randomUUID() };
      const topup = await walletApi.start(String(value), provider, request.current.id);
      request.current = null;
      if (topup.status === 'pending') setCheckout(topup);
      setRevision((n) => n + 1);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'شروع شارژ انجام نشد.');
    } finally {
      setBusy(false);
    }
  }

  async function finish(outcome: 'success' | 'cancel') {
    if (!checkout || busy) return;
    setBusy(true);
    setError('');
    try {
      await walletApi.finish(checkout.id, outcome);
      setCheckout(null);
      setRevision((n) => n + 1);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'نتیجهٔ شارژ دریافت نشد.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mx-auto w-full max-w-5xl space-y-6 px-4 py-8 text-[#183B56] sm:px-8">
      <h1 className="text-2xl font-extrabold">کیف پول</h1>
      {error && <div role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-800">
        {error} {!wallet && <button type="button" className="ms-2 underline" onClick={() => { setError(''); setRevision((n) => n + 1); }}>تلاش دوباره</button>}
      </div>}
      {!hydrated && <p role="status">در حال بررسی حساب…</p>}
      {hydrated && !user && <Button onClick={() => navigate('login', { returnTo: 'wallet' })}>ورود به کیف پول</Button>}
      {user && !wallet && !error && <p role="status">در حال دریافت موجودی…</p>}
      {user && wallet && <>
        <dl className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {[
            ['اعتبار اولیه', wallet.initial_credit], ['شارژ آزمایشی', wallet.sandbox_credit],
            ['موجودی قابل‌مصرف', wallet.available], ['ودیعهٔ مسدودشده', wallet.held],
          ].map(([label, value]) => <div key={label} className="rounded-2xl border bg-white p-4">
            <dt className="text-sm text-muted-foreground">{label}</dt><dd className="mt-2 font-extrabold">{auctionMoney(value)}</dd>
          </div>)}
        </dl>
        {!!wallet.purchases?.length && <section className="rounded-2xl border bg-white p-5"><h2 className="font-bold">آخرین خریدهای اتوگالری</h2><ul className="divide-y">{wallet.purchases.map(p => <li key={p.id} className="flex flex-wrap justify-between gap-2 py-3 text-sm"><span>{p.kind === 'plan' ? (p.tier === 'agency' ? 'اشتراک نمایندگی آزادگذر' : p.tier === 'pro' ? 'اشتراک اتوگالری حرفه‌ای' : 'اشتراک اتوگالری عادی') : 'بسته ۵ اعتبار آگهی'}{p.kind === 'plan' && (' · ' + (p.term_months ?? 3).toLocaleString('fa-IR') + ' ماهه')} · رسید {p.id}</span><span>{auctionMoney(p.amount)} · {new Date(p.created_at).toLocaleDateString('fa-IR')}</span></li>)}</ul></section>}
        {['gallery-plan', 'agency-plan'].includes(String(pageData?.returnTo)) && <Button variant="outline" onClick={() => navigate(pageData?.returnTo === 'agency-plan' ? 'agency-dashboard' : 'gallery-dashboard', { tab: 'subscription', tier: pageData?.tier, term: pageData?.term })}>بازگشت به خرید اشتراک</Button>}
        {wallet.sandbox_enabled && <form onSubmit={start} className="grid items-end gap-3 rounded-2xl border bg-white p-5 sm:grid-cols-[1fr_1fr_auto]">
          <h2 className="font-bold sm:col-span-3">شارژ آزمایشی کیف پول</h2>
          {wallet.gateways.length ? <>
            <label className="space-y-1 text-sm"><span>مبلغ به تومان</span>
              <Input dir="ltr" inputMode="numeric" required value={amount} onChange={(event) => {
                const next = normalizeAuthDigits(event.target.value).replace(/[٬,\s]/g, '');
                if (/^[0-9]{0,9}$/.test(next)) setAmount(next);
              }} />
            </label>
            <label className="space-y-1 text-sm"><span>درگاه آزمایشی</span>
              <select value={provider} onChange={(event) => setProvider(event.target.value)} className="h-9 w-full rounded-md border bg-white px-2">
                <option value="">پیشنهادی · {wallet.gateways[0].name}</option>
                {wallet.gateways.map((gateway) => <option key={gateway.provider} value={gateway.provider}>{gateway.name}</option>)}
              </select>
            </label>
            <Button disabled={busy}>شروع شارژ آزمایشی</Button>
          </> : <p className="text-sm sm:col-span-3">درگاه آزمایشی فعالی وجود ندارد.</p>}
        </form>}
        <section className="rounded-2xl border bg-white p-5">
          <h2 className="font-bold">آخرین شارژها</h2>
          {wallet.topups.length ? <ul className="mt-3 divide-y">
            {wallet.topups.map((topup) => <li key={topup.id} className="flex flex-wrap items-center justify-between gap-2 py-3 text-sm">
              <span>{auctionMoney(topup.amount)} · {topup.gateway_name}</span>
              <span>{labels[topup.status]}</span>
              {wallet.sandbox_enabled && topup.status === 'pending' && <Button variant="outline" size="sm" onClick={() => setCheckout(topup)}>ادامهٔ آزمایش</Button>}
            </li>)}
          </ul> : <p className="mt-3 text-sm text-muted-foreground">هنوز شارژی ثبت نشده است.</p>}
        </section>
      </>}
      <Dialog open={Boolean(checkout)} onOpenChange={(open) => { if (!open && !busy) setCheckout(null); }}>
        <DialogContent dir="rtl">
          <DialogHeader>
            <DialogTitle>درگاه آزمایشی {checkout?.gateway_name}</DialogTitle>
            <DialogDescription>{checkout && auctionMoney(checkout.amount)} · شبیه‌ساز پرداخت کاروو</DialogDescription>
          </DialogHeader>
          {error && <p role="alert" className="text-sm text-red-800">{error}</p>}
          <div className="flex flex-wrap gap-2">
            <Button disabled={busy} onClick={() => void finish('success')}>شبیه‌سازی پرداخت موفق</Button>
            <Button disabled={busy} variant="outline" onClick={() => void finish('cancel')}>لغو پرداخت آزمایشی</Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
