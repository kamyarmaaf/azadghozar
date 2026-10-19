'use client';

import { useRef, useState, type FormEvent } from 'react';
import { Phone, Mail, MapPin, Clock, Send, Instagram, MessageCircle, CheckCircle2, Loader2 } from 'lucide-react';
import { fetchContactPage, submitContactMessage, type ContactMessageResult } from '@/lib/contact-api';
import { usePublishedPage } from '@/hooks/use-published-page';
import { useNavigation } from '@/stores/navigation';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';

function webUrl(value: string): string | undefined {
  try {
    const url = new URL(value);
    return ['https:', 'http:'].includes(url.protocol) ? url.toString() : undefined;
  } catch { return undefined; }
}

export function ContactPage() {
  const navigateTo = useNavigation((state) => state.navigateTo);
  const { data: page, loading, error, reload } = usePublishedPage(fetchContactPage);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [subject, setSubject] = useState('');
  const [message, setMessage] = useState('');
  const [submitted, setSubmitted] = useState<ContactMessageResult | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState('');
  const submissionLock = useRef(false);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submissionLock.current || !page) return;
    submissionLock.current = true;
    setSubmitting(true);
    setSubmitError('');
    try {
      const result = await submitContactMessage({ name: name.trim(), email: email.trim(), phone: phone.trim(), subject, message: message.trim() });
      if (!result?.id) throw new Error('تأیید ثبت پیام دریافت نشد؛ لطفاً دوباره تلاش کنید.');
      setSubmitted(result);
      setName(''); setEmail(''); setPhone(''); setSubject(''); setMessage('');
    } catch (reason) {
      setSubmitError(reason instanceof Error ? reason.message : 'ارسال پیام انجام نشد؛ لطفاً دوباره تلاش کنید.');
    } finally {
      submissionLock.current = false;
      setSubmitting(false);
    }
  };

  const instagram = page ? webUrl(page.instagram_url) : undefined;
  const whatsapp = page ? webUrl(page.whatsapp_url) : undefined;
  const mapLink = page ? webUrl(page.map_link) : undefined;
  const mapEmbed = page?.map_embed_url.startsWith('https://') ? webUrl(page.map_embed_url) : undefined;

  return (
    <div className="min-h-screen bg-background">
      <div className="mx-auto max-w-7xl px-4 py-6">
        <Button variant="ghost" className="mb-5" onClick={() => navigateTo('home')}>خانه / تماس با ما</Button>
        {loading ? <p role="status" className="flex items-center justify-center gap-2 py-20"><Loader2 className="size-5 animate-spin" />در حال دریافت اطلاعات...</p> : error || !page ? (
          <Card role="alert" className="p-8 text-center"><h1 className="mb-3 text-xl font-bold">تماس با ما</h1><p className="mb-4 text-sm text-muted-foreground">{error || 'اطلاعات تماس هنوز منتشر نشده است.'}</p><Button variant="outline" onClick={reload}>تلاش دوباره</Button></Card>
        ) : <>
          <div className="mb-8"><h1 className="text-2xl font-bold md:text-3xl">{page.title}</h1>{page.subtitle && <p className="mt-2 text-sm text-muted-foreground">{page.subtitle}</p>}</div>
          <div className="grid gap-6 lg:grid-cols-5">
            <Card className="p-6 lg:col-span-3">
              <h2 className="mb-5 text-lg font-bold">{page.form_title}</h2>
              {submitted ? <div role="status" className="py-10 text-center"><CheckCircle2 className="mx-auto mb-4 size-12 text-emerald-600" /><h3 className="mb-3 text-lg font-bold">پیام شما ثبت شد</h3><p className="mb-2 text-sm text-muted-foreground">کد پیگیری پیام:</p><p dir="ltr" className="mb-6 break-all text-sm font-medium">{submitted.id}</p><Button variant="outline" onClick={() => setSubmitted(null)}>ارسال پیام جدید</Button></div> : (
                <form onSubmit={handleSubmit} aria-busy={submitting}>
                  <fieldset disabled={submitting} className="space-y-4">
                    <div className="grid gap-4 sm:grid-cols-2">
                      <div className="space-y-2"><Label htmlFor="c-name">نام و نام خانوادگی</Label><Input id="c-name" name="name" autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} minLength={2} maxLength={120} required /></div>
                      <div className="space-y-2"><Label htmlFor="c-email">ایمیل</Label><Input id="c-email" name="email" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} maxLength={254} required dir="ltr" /></div>
                    </div>
                    <div className="grid gap-4 sm:grid-cols-2">
                      <div className="space-y-2"><Label htmlFor="c-phone">شماره تماس (اختیاری)</Label><Input id="c-phone" name="phone" type="tel" autoComplete="tel" value={phone} onChange={(e) => setPhone(e.target.value)} maxLength={16} dir="ltr" /></div>
                      <div className="space-y-2"><Label htmlFor="c-subject">موضوع</Label><select id="c-subject" name="subject" className="flex h-9 w-full rounded-md border border-input bg-transparent px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" value={subject} onChange={(e) => setSubject(e.target.value)} required><option value="">انتخاب کنید</option>{page.subjects.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}</select></div>
                    </div>
                    <div className="space-y-2"><Label htmlFor="c-message">پیام شما</Label><Textarea id="c-message" name="message" value={message} onChange={(e) => setMessage(e.target.value)} minLength={10} maxLength={4000} rows={6} required /></div>
                    {submitError && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">{submitError}</p>}
                    <Button type="submit" disabled={submitting} className="w-full">{submitting ? <Loader2 className="size-4 animate-spin" /> : <Send className="size-4" />}{submitting ? 'در حال ارسال...' : 'ارسال پیام'}</Button>
                  </fieldset>
                </form>
              )}
            </Card>
            <div className="space-y-4 lg:col-span-2">
              <Card className="p-6"><h2 className="mb-5 text-lg font-bold">{page.information_title}</h2><div className="space-y-5 text-sm">
                {page.address && <div className="flex items-start gap-3"><MapPin className="size-5 shrink-0 text-gold-dark" /><div><p className="mb-1 font-medium">آدرس</p><p className="whitespace-pre-line leading-7 text-muted-foreground">{page.address}</p></div></div>}
                {page.phone && <div className="flex items-start gap-3"><Phone className="size-5 shrink-0 text-gold-dark" /><div><p className="mb-1 font-medium">تلفن</p><a href={`tel:${page.phone}`} dir="ltr" className="inline-block text-muted-foreground hover:underline">{page.phone}</a></div></div>}
                {page.email && <div className="flex items-start gap-3"><Mail className="size-5 shrink-0 text-gold-dark" /><div className="min-w-0"><p className="mb-1 font-medium">ایمیل</p><a href={`mailto:${page.email}`} dir="ltr" className="inline-block break-all text-muted-foreground hover:underline">{page.email}</a></div></div>}
                {page.working_hours && <div className="flex items-start gap-3"><Clock className="size-5 shrink-0 text-gold-dark" /><div><p className="mb-1 font-medium">ساعات کاری</p><p className="whitespace-pre-line leading-7 text-muted-foreground">{page.working_hours}</p></div></div>}
              </div></Card>
              {(instagram || whatsapp) && <Card className="p-6"><h2 className="mb-4 font-bold">{page.social_title}</h2><div className="flex flex-wrap gap-4">{instagram && <a href={instagram} target="_blank" rel="noopener noreferrer" className="flex items-center gap-2 text-sm"><Instagram className="size-4 text-gold-dark" />اینستاگرام</a>}{whatsapp && <a href={whatsapp} target="_blank" rel="noopener noreferrer" className="flex items-center gap-2 text-sm"><MessageCircle className="size-4 text-gold-dark" />واتساپ</a>}</div></Card>}
              {(mapEmbed || mapLink) && <Card className="overflow-hidden p-0">{mapEmbed && <iframe title="موقعیت آزادگذر" src={mapEmbed} loading="lazy" referrerPolicy="no-referrer" sandbox="allow-scripts allow-same-origin" className="h-64 w-full border-0" />}{mapLink && <a href={mapLink} target="_blank" rel="noopener noreferrer" className="block p-4 text-center text-sm text-brand hover:underline">مشاهده روی نقشه</a>}</Card>}
            </div>
          </div>
        </>}
      </div>
    </div>
  );
}
