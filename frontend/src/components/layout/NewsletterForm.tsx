'use client';
import { useState } from 'react';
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
  return <form onSubmit={submit} className="max-w-xl space-y-3 text-white/80"><h3 className="font-semibold">خبرنامه آزادگذر</h3><div className="flex gap-2"><Input type="email" aria-label="ایمیل خبرنامه" required dir="ltr" placeholder="you@example.com" value={email} onChange={e => setEmail(e.target.value)} /><Button type="submit" disabled={busy || !consent}>عضویت</Button></div><label className="flex gap-2 text-xs"><input type="checkbox" required checked={consent} onChange={e => setConsent(e.target.checked)} />با ثبت ایمیلم برای دریافت خبرنامه موافقم.</label><p role="status" className="text-sm">{message}</p></form>;
}
