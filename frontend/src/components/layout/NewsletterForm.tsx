'use client';
import { useState } from 'react';
import { Send } from 'lucide-react';
import { apiRequest } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
export function NewsletterForm() {
  const [email, setEmail] = useState('');
  const [consent, setConsent] = useState(false);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  async function submit(e: React.FormEvent) {
    e.preventDefault(); setBusy(true);
    try { await apiRequest('/operations/newsletter/', { method: 'POST', body: JSON.stringify({ email, consent }) }); setMessage('درخواست عضویت شما ثبت شد.'); setEmail(''); setConsent(false); }
    catch (e) { setMessage(e instanceof Error ? e.message : 'ثبت انجام نشد.'); }
    finally { setBusy(false); }
  }
  return (
    <form onSubmit={submit} className="flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
      <div>
        <h4 className="mb-1 text-sm font-semibold text-white/90">عضویت در خبرنامه</h4>
        <p className="text-xs leading-5 text-white/65">از آخرین خودروها و تخفیف‌های ویژه مطلع شوید</p>
      </div>
      <div className="w-full min-w-0 space-y-2 md:w-auto">
        <div className="flex gap-2">
          <Input
            type="email"
            aria-label="ایمیل خبرنامه"
            autoComplete="email"
            required
            dir="ltr"
            placeholder="ایمیل خود را وارد کنید"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            className="h-10 flex-1 rounded-lg border-white/20 bg-white/8 text-sm text-white placeholder:text-white/60 focus-visible:border-[#c8a06a] focus-visible:ring-[#c8a06a]/30 md:w-64"
          />
          <Button type="submit" disabled={busy || !consent} className="h-10 shrink-0 rounded-lg bg-[#c8a06a] px-3 font-semibold text-[#183b56] hover:bg-[#d7b786] sm:px-5">
            <Send className="size-4" aria-hidden="true" />
            {busy ? 'در حال ثبت…' : 'عضویت'}
          </Button>
        </div>
        <label className="flex items-start gap-2 text-xs leading-5 text-white/80">
          <input type="checkbox" className="mt-1 shrink-0 accent-[#c8a06a]" required checked={consent} onChange={(event) => setConsent(event.target.checked)} />
          با ثبت ایمیلم برای دریافت خبرنامه موافقم.
        </label>
        <p role="status" className="text-sm text-white/90 empty:hidden">{message}</p>
      </div>
    </form>
  );
}
