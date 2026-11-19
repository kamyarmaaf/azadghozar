'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { walletApi, type Gateway } from '@/lib/wallet-api';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

function GatewayRow({ gateway, onSave, busy }: { gateway: Gateway; onSave: (value: Gateway) => void; busy: boolean }) {
  const [enabled, setEnabled] = useState(gateway.enabled);
  const [priority, setPriority] = useState(String(gateway.priority));

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    onSave({ ...gateway, enabled, priority: Number(priority) });
  }

  return (
    <form onSubmit={submit} className="flex flex-wrap items-end gap-4 border-t py-4">
      <strong className="min-w-20 self-center">{gateway.name}</strong>
      <label className="flex items-center gap-2 self-center text-sm">
        <input type="checkbox" checked={enabled} onChange={(event) => setEnabled(event.target.checked)} /> فعال
      </label>
      <label className="w-24 text-sm">
        <span>اولویت</span>
        <Input type="number" min="1" max="999" required value={priority} onChange={(event) => setPriority(event.target.value)} />
      </label>
      <Button disabled={busy || (enabled === gateway.enabled && Number(priority) === gateway.priority)}>ذخیره</Button>
    </form>
  );
}

export function AdminPaymentGatewaysPanel() {
  const [data, setData] = useState<Awaited<ReturnType<typeof walletApi.gateways>> | null>(null);
  const [message, setMessage] = useState('');
  const [error, setError] = useState(false);
  const [busy, setBusy] = useState(false);
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    walletApi.gateways(controller.signal)
      .then((result) => { if (!controller.signal.aborted) setData(result); })
      .catch((reason) => {
        if (!controller.signal.aborted) { setError(true); setMessage(reason.message); }
      });
    return () => controller.abort();
  }, [retry]);

  async function save(gateway: Gateway) {
    setBusy(true);
    setMessage('');
    try {
      setData(await walletApi.updateGateway(gateway));
      setError(false);
      setMessage('تنظیمات درگاه ذخیره شد.');
    } catch (reason) {
      setError(true);
      setMessage(reason instanceof Error ? reason.message : 'ذخیره انجام نشد.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="rounded-2xl border bg-white p-5">
      <h2 className="text-lg font-bold">درگاه‌های پرداخت</h2>
      <p className="my-3 text-sm text-muted-foreground">
        درگاه فعال با عدد اولویت کمتر، گزینهٔ پیشنهادی شارژ است. حالت آزمایشی در این محیط {data?.sandbox_enabled ? 'فعال است.' : data ? 'غیرفعال است.' : 'در حال بررسی است.'}
      </p>
      {message && <p role={error ? 'alert' : 'status'} className="mb-3 text-sm">{message}</p>}
      {error && !data && <Button variant="outline" onClick={() => { setError(false); setMessage(''); setRetry((n) => n + 1); }}>تلاش دوباره</Button>}
      {data?.gateways.map((gateway) => <GatewayRow key={gateway.provider} gateway={gateway} onSave={(value) => void save(value)} busy={busy} />)}
    </section>
  );
}
