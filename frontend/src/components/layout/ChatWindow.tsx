'use client';

import { useEffect, useRef, useState } from 'react';
import {
  Bot,
  Headphones,
  LoaderCircle,
  MessageCircle,
  Phone,
  RotateCcw,
  Send,
  X,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { BaleIcon, TelegramIcon, WhatsAppIcon } from '@/components/layout/support-channel-icons';
import { toast } from '@/hooks/use-toast';
import { usePublicConfiguration } from '@/hooks/use-public-configuration';
import {
  fetchSupportHistory,
  closeSupportConversation,
  startSupportConversation,
  supportStatusLabels,
  requestHumanSupport,
  sendSupportMessage,
  type SupportMessage,
  type SupportSender,
  type SupportState,
} from '@/lib/support-chat-api';
import { useAuth } from '@/stores/auth';
import { cn } from '@/lib/utils';
import { fetchContactPage, type ContactPageContent } from '@/lib/contact-api';

interface ChatItem {
  id: string;
  sender: SupportSender;
  text: string;
  pending?: boolean;
  createdAt?: string;
}

const quickQuestions = [
  'چطور خودرو بخرم؟',
  'چطور آگهی فروش ثبت کنم؟',
  'چطور در مزایده شرکت کنم؟',
  'شناسنامه هوشمند خودرو چیست؟',
  'چطور درخواست کارشناسی بدهم؟',
  'نمایندگی‌ها را از کجا ببینم؟',
];

const welcomeMessage: ChatItem = {
  id: 'welcome',
  sender: 'ai',
  text: 'سلام! من دستیار آزادگذر هستم. سؤال‌تان را بنویسید یا یکی از سؤال‌های آماده را انتخاب کنید.',
};

function toChatItem(message: SupportMessage): ChatItem {
  return { id: String(message.id), sender: message.sender, text: message.text, createdAt: message.created_at };
}

const supportLinkClass =
  'grid size-11 place-items-center rounded-full text-white shadow-lg motion-safe:transition-transform motion-safe:hover:scale-110';

export function ChatWindow({ aboveMobileNavigation = false }: { aboveMobileNavigation?: boolean }) {
  const accountId = useAuth((state) => state.currentUser?.id ?? 'guest');
  return <SupportWidget key={accountId} aboveMobileNavigation={aboveMobileNavigation} />;
}

function SupportWidget({ aboveMobileNavigation }: { aboveMobileNavigation: boolean }) {
  const currentUser = useAuth(state => state.currentUser);
  const siteSupportPhone = usePublicConfiguration()?.settings.support_phone;
  const [open, setOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [contact, setContact] = useState<ContactPageContent | null>(null);
  const [message, setMessage] = useState('');
  const [messages, setMessages] = useState<ChatItem[]>([welcomeMessage]);
  const [loaded, setLoaded] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const [historyRetry, setHistoryRetry] = useState(0);
  const [supportMode, setSupportMode] = useState(false);
  const [waitingForSupport, setWaitingForSupport] = useState(false);
  const [conversationId, setConversationId] = useState<string | null>(null);
  const [status, setStatus] = useState<SupportState['status']>('open');
  const [closingNote, setClosingNote] = useState('');
  const [confirmEnd, setConfirmEnd] = useState(false);
  const [hasOlder, setHasOlder] = useState(false);
  const [olderView, setOlderView] = useState(false);
  const [supportName, setSupportName] = useState('');
  const [supportPhoneInput, setSupportPhoneInput] = useState('');
  const [supportText, setSupportText] = useState('');
  const [supportError, setSupportError] = useState('');
  const showSupportForm = supportMode && !waitingForSupport && status !== 'closed';
  const messageList = useRef<HTMLDivElement>(null);
  const sendingLock = useRef(false);
  const lastReceivedId = useRef(0);
  const pendingSequence = useRef(0);
  const pollingLock = useRef(false);
  function applyState(result: SupportState) {
    setConversationId(result.conversation_id);
    setStatus(result.status);
    setClosingNote(result.closing_note);
    setWaitingForSupport(result.waiting_for_support);
    if (result.status === 'closed') { setSupportMode(false); setConfirmEnd(false); }
  }
  const whatsappUrl = contact?.whatsapp_url.trim();
  const supportPhone = contact?.phone.trim() || siteSupportPhone?.trim();
  const supportChannels = [
    {
      label: 'واتساپ',
      icon: WhatsAppIcon,
      href: whatsappUrl && /^https?:\/\//i.test(whatsappUrl) ? whatsappUrl : undefined,
      color: 'bg-[#16845B]/50 hover:bg-[#16845B]/90',
      unavailable: 'لینک واتساپ پشتیبانی هنوز ثبت نشده است.',
    },
    {
      label: 'تلگرام',
      icon: TelegramIcon,
      href: 'https://t.me/azadgozar',
      color: 'bg-[#2C526D] hover:bg-[#183B56]',
    },
    {
      label: 'بله',
      icon: BaleIcon,
      href: 'https://bale.ai/azadgozar',
      color: 'bg-[#C8A06A] hover:bg-[#9A7444]',
    },
    {
      label: 'تماس تلفنی',
      icon: Phone,
      href: supportPhone ? `tel:${supportPhone}` : undefined,
      color: 'bg-[#183B56] hover:bg-[#2C526D]',
      unavailable: 'شمارهٔ تلفن پشتیبانی هنوز ثبت نشده است.',
    },
  ];

  useEffect(() => {
    if (!menuOpen || contact) return;
    const controller = new AbortController();
    void fetchContactPage(controller.signal)
      .then((page) => { if (!controller.signal.aborted) setContact(page); })
      .catch(() => undefined);
    return () => controller.abort();
  }, [contact, menuOpen]);

  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    fetchSupportHistory({ signal: controller.signal })
      .then((result) => {
        if (controller.signal.aborted) return;
        lastReceivedId.current = result.messages.at(-1)?.id ?? 0;
        setMessages([welcomeMessage, ...result.messages.map(toChatItem)]);
        applyState(result);
        setHasOlder(result.has_older);
        setOlderView(false);
        setLoaded(true);
        setError('');
      })
      .catch(() => {
        if (!controller.signal.aborted) setError('تاریخچه گفتگو بارگذاری نشد؛ می‌توانید دوباره تلاش کنید.');
      });
    return () => controller.abort();
  }, [historyRetry, open]);

  useEffect(() => {
    if (!open || !conversationId || !loaded || status === 'closed' || olderView) return;
    const controller = new AbortController();
    const interval = window.setInterval(() => {
      if (sendingLock.current || pollingLock.current || document.visibilityState !== 'visible') return;
      pollingLock.current = true;
      void fetchSupportHistory({ signal: controller.signal, afterId: lastReceivedId.current, conversationId }).then((result) => {
        if (controller.signal.aborted) return;
        applyState(result);
        if (!result.messages.length) return;
        lastReceivedId.current = result.messages.at(-1)?.id ?? lastReceivedId.current;
        setMessages((current) => {
          const known = new Set(current.map((item) => item.id));
          const merged = [...current.filter(item => item.id !== 'welcome'), ...result.messages.map(toChatItem).filter((item) => !known.has(item.id))];
          if (merged.length > 100) setHasOlder(true);
          return [welcomeMessage, ...merged.slice(-100)];
        });
      }).catch(() => { if (!controller.signal.aborted) setError('بررسی پیام‌های جدید انجام نشد؛ برای تازه‌سازی تلاش دوباره را بزنید.'); })
        .finally(() => { pollingLock.current = false; });
    }, 8_000);
    return () => { controller.abort(); window.clearInterval(interval); pollingLock.current = false; };
  }, [open, conversationId, loaded, status, olderView]);

  useEffect(() => {
    if (open && (messages.length > 1 || showSupportForm)) {
      const list = messageList.current;
      list?.scrollTo({ top: list.scrollHeight });
    }
  }, [messages, open, sending, showSupportForm]);

  const handleSendMessage = async (text = message) => {
    const cleanText = text.trim();
    if (!cleanText || !loaded || sendingLock.current || status === 'closed' || olderView) return;
    sendingLock.current = true;

    pendingSequence.current += 1;
    const temporaryId = `pending-${pendingSequence.current}`;
    setMessage('');
    setError('');
    setSending(true);
    setMessages((current) => [
      ...current,
      { id: temporaryId, sender: 'user', text: cleanText, pending: true },
    ]);

    try {
      const result = await sendSupportMessage(cleanText, conversationId);
      setMessages((current) => [
        ...current.filter((item) => item.id !== temporaryId),
        toChatItem(result),
        ...(result.reply ? [toChatItem(result.reply)] : []),
      ]);
      applyState(result);
      setLoaded(true);
    } catch (reason) {
      setMessages((current) => current.filter((item) => item.id !== temporaryId));
      setMessage(cleanText);
      setError(reason instanceof Error ? reason.message : 'ارسال پیام انجام نشد.');
      setHistoryRetry(value => value + 1);
    } finally {
      sendingLock.current = false;
      setSending(false);
    }
  };

  async function sendHandoff() {
    if (sendingLock.current || waitingForSupport) return;
    sendingLock.current = true;
    setSending(true);
    setSupportError('');
    try {
      const result = await requestHumanSupport({ name: supportName.trim(), phone: supportPhoneInput.trim(), text: supportText.trim(), conversation_id: conversationId });
      setMessages((current) => current.some((item) => item.id === String(result.id)) ? current : [...current, toChatItem(result)]);
      applyState(result);
      setSupportMode(false);
      setSupportName('');
      setSupportPhoneInput('');
      setSupportText('');
    } catch (reason) {
      setSupportError(reason instanceof Error ? reason.message : 'ثبت درخواست انجام نشد.');
    } finally {
      sendingLock.current = false;
      setSending(false);
    }
  }

  async function endOrStart(start = false) {
    if (sendingLock.current || (!start && !conversationId)) return;
    sendingLock.current = true; setSending(true); setError('');
    try {
      const result = start ? await startSupportConversation() : await closeSupportConversation(conversationId!);
      applyState(result);
      setConfirmEnd(false);
      setMessage('');
      if (start) {
        setMessages([welcomeMessage]); setSupportMode(false); setOlderView(false);
        setHasOlder(false); lastReceivedId.current = 0;
        setHistoryRetry(value => value + 1);
      }
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'تغییر وضعیت گفتگو انجام نشد.'); }
    finally { sendingLock.current = false; setSending(false); }
  }

  async function loadOlder() {
    const firstId = messages.find(item => /^\d+$/.test(item.id))?.id;
    if (!firstId || sendingLock.current) return;
    sendingLock.current = true; setSending(true);
    try {
      const result = await fetchSupportHistory({ conversationId, beforeId: Number(firstId) });
      setMessages([welcomeMessage, ...result.messages.map(toChatItem)]);
      applyState(result); setHasOlder(result.has_older); setOlderView(true);
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'پیام‌ها دریافت نشد.'); }
    finally { sendingLock.current = false; setSending(false); }
  }

  return (
    <div className={cn(
      'fixed left-3 z-50 flex max-w-[calc(100vw-1.5rem)] flex-col items-end gap-3 sm:left-4',
      aboveMobileNavigation ? 'bottom-[calc(5.5rem+env(safe-area-inset-bottom))] md:bottom-6' : 'bottom-4 sm:bottom-6',
    )} dir="rtl">
      {open && <section
        id="floating-support-chat"
        role="dialog"
        aria-label="دستیار و پشتیبانی آزادگذر"
        className={cn(
          'absolute bottom-14 left-0 flex max-h-[calc(100dvh-5rem)] w-[min(22rem,calc(100vw-1.5rem))] origin-bottom-left flex-col overflow-hidden rounded-2xl border border-[#E7E3DC] bg-white shadow-premium-lg motion-safe:animate-in motion-safe:fade-in motion-safe:zoom-in-95 motion-safe:duration-300 sm:bottom-16 sm:max-h-[calc(100dvh-6rem)] sm:w-96',
          aboveMobileNavigation && 'max-md:max-h-[calc(100dvh-10.5rem-env(safe-area-inset-bottom))]',
        )}
      >
        <header className="bg-[#183B56] p-3 text-white sm:p-4">
          <div className="flex items-center justify-between gap-3">
            <div className="flex min-w-0 items-center gap-3">
              <div className="grid size-9 shrink-0 place-items-center rounded-full bg-[#C8A06A]/20">
                <Bot className="size-5 text-[#C8A06A]" />
              </div>
              <div className="min-w-0">
                <h2 className="truncate text-sm font-semibold">{waitingForSupport || showSupportForm ? 'پشتیبانی آزادگذر' : 'دستیار آزادگذر'}</h2>
                <p role="status" className="text-xs text-white/80">{loaded ? supportStatusLabels[status] : 'در حال دریافت گفتگو…'}</p>
              </div>
            </div>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="size-8 shrink-0 text-white/70 hover:bg-white/10 hover:text-white"
              onClick={() => setOpen(false)}
              aria-label="کوچک‌کردن پنجره پشتیبانی"
              title="کوچک‌کردن پنجره؛ گفتگو پایان نمی‌یابد"
            >
              <X className="size-4" />
            </Button>
          </div>
          {loaded && conversationId && status !== 'closed' && <button type="button" disabled={sending} onClick={() => setConfirmEnd(true)} className="mt-2 rounded-lg border border-white/30 px-3 py-1.5 text-xs hover:bg-white/10 disabled:opacity-50">پایان گفتگو</button>}
        </header>

        <div ref={messageList} className="flex h-[min(24rem,58dvh)] min-h-0 flex-col gap-3 overflow-y-auto p-3 sm:p-4" aria-live="polite">
          {!loaded && !error && (
            <div className="flex h-full items-center justify-center text-xs text-muted-foreground">
              <LoaderCircle className="ml-2 size-4 animate-spin" /> در حال دریافت گفتگو...
            </div>
          )}

          {(loaded || error) && (
            <div className="flex flex-col gap-3">
              {hasOlder && <Button variant="outline" size="sm" disabled={sending} onClick={() => void loadOlder()}>پیام‌های قبلی</Button>}
              {olderView && <Button variant="outline" size="sm" onClick={() => setHistoryRetry(value => value + 1)}>بازگشت به پیام‌های جدید</Button>}
              {messages.map((item) => (
                <div
                  key={item.id}
                  className={cn(
                    'max-w-[88%] whitespace-pre-wrap break-words rounded-xl px-3 py-2 text-sm leading-6',
                    item.sender === 'user' ? 'self-start rounded-tr-sm bg-[#183B56] text-white'
                      : item.sender === 'support' ? 'self-end rounded-tl-sm border border-[#C8A06A]/30 bg-[#C8A06A]/10 text-[#1F2328]'
                        : 'self-end rounded-tl-sm bg-[#E7E3DC] text-[#1F2328]',
                    item.pending && 'opacity-60',
                  )}
                >
                  <span className="mb-0.5 block text-[10px] opacity-60">
                    {item.sender === 'user'
                      ? 'شما'
                      : item.sender === 'support'
                        ? 'پشتیبان آزادگذر'
                        : 'دستیار'}
                  </span>
                  {item.text}
                  {item.createdAt && <time className="mt-1 block text-[10px] opacity-60" dateTime={item.createdAt}>{new Date(item.createdAt).toLocaleString('fa-IR', { timeZone: 'Asia/Tehran', dateStyle: 'short', timeStyle: 'short' })}</time>}
                </div>
              ))}

              {messages.length === 1 && !showSupportForm && status === 'open' && (
                <div className="grid gap-1.5">
                  {quickQuestions.map((question) => (
                    <button
                      key={question}
                      type="button"
                      disabled={!loaded || sending}
                      onClick={() => void handleSendMessage(question)}
                      className="rounded-lg border border-[#E7E3DC] px-3 py-2 text-right text-xs leading-5 transition-colors hover:border-[#C8A06A]/55 hover:bg-[#C8A06A]/5"
                    >
                      {question}
                    </button>
                  ))}
                </div>
              )}

              {sending && (
                <div className="flex items-center gap-2 self-start rounded-xl bg-[#E7E3DC] px-3 py-2 text-xs text-muted-foreground">
                  <LoaderCircle className="size-4 animate-spin" /> در حال بررسی…
                </div>
              )}
            </div>
          )}
          {showSupportForm && (
            <form
              className="shrink-0 space-y-2 rounded-xl border border-[#C8A06A]/35 bg-[#C8A06A]/5 p-3"
              onSubmit={(event) => { event.preventDefault(); void sendHandoff(); }}
            >
              <strong className="block text-sm">اتصال به پشتیبانی</strong>
              <p className="text-xs text-muted-foreground">نام، موبایل و توضیح درخواست را وارد کنید.</p>
              <Input required aria-label="نام و نام خانوادگی" placeholder="نام و نام خانوادگی" autoComplete="name" minLength={2} maxLength={120} value={supportName} onChange={(event) => setSupportName(event.target.value)} className="h-9 bg-white" />
              <Input required aria-label="شماره موبایل" placeholder="شماره موبایل ۰۹…" autoComplete="tel" type="tel" inputMode="tel" maxLength={32} value={supportPhoneInput} onChange={(event) => setSupportPhoneInput(event.target.value)} className="h-9 bg-white" />
              <textarea required aria-label="موضوع درخواست" placeholder="موضوع درخواست" maxLength={2000} value={supportText} onChange={(event) => setSupportText(event.target.value)} className="min-h-20 w-full rounded-lg border border-input bg-white px-3 py-2 text-sm outline-none focus:border-[#C8A06A]" />
              {supportError && <p role="alert" className="rounded-lg bg-red-50 p-2 text-xs text-red-700">{supportError}</p>}
              <Button type="submit" className="w-full bg-[#183B56] text-white" disabled={sending || !supportName.trim() || !supportPhoneInput.trim() || !supportText.trim()}>
                <Headphones className="size-4" /> ثبت در صف پشتیبانی
              </Button>
              <button type="button" className="w-full py-1 text-xs font-medium text-[#183B56] hover:underline" onClick={() => setSupportMode(false)}>بازگشت به گفتگو</button>
            </form>
          )}
        </div>

        {error && (
          <div className="flex items-center justify-between gap-2 border-t border-red-100 bg-red-50 px-3 py-2 text-[11px] text-red-700">
            <span>{error}</span>
            <button
              type="button"
              className="shrink-0 rounded-md p-1 hover:bg-red-100"
              onClick={() => { setLoaded(false); setError(''); setHistoryRetry((value) => value + 1); }}
              aria-label="تلاش دوباره"
            >
              <RotateCcw className="size-3.5" />
            </button>
          </div>
        )}

        {confirmEnd && <div className="shrink-0 border-t bg-amber-50 p-3 text-xs"><p>گفتگو پایان یابد؟ پیام‌ها برای پیگیری نگهداری می‌شوند.</p><div className="mt-2 flex gap-2"><Button size="sm" disabled={sending} onClick={() => void endOrStart()}>بله، پایان گفتگو</Button><Button size="sm" variant="outline" disabled={sending} onClick={() => setConfirmEnd(false)}>ادامه گفتگو</Button></div></div>}
        {status === 'closed' && <div className="shrink-0 border-t bg-[#f7f5f0] p-3 text-sm"><p className="font-semibold">این گفتگو پایان یافته است.</p>{closingNote && <p className="mt-1 whitespace-pre-wrap break-words text-xs">{closingNote}</p>}<Button className="mt-3 w-full" disabled={sending} onClick={() => void endOrStart(true)}>شروع گفتگوی جدید</Button></div>}
        {!showSupportForm && !confirmEnd && status !== 'closed' && <form
          className="border-t border-[#E7E3DC] bg-white p-3"
          onSubmit={(event) => {
            event.preventDefault();
            void handleSendMessage();
          }}
        >
          <div className="flex gap-2">
            <Input
              value={message}
              onChange={(event) => setMessage(event.target.value)}
              maxLength={2000}
              disabled={sending || !loaded || olderView}
              placeholder={waitingForSupport ? 'پیام برای پشتیبان بنویسید…' : 'سؤال خود را بنویسید…'}
              className="h-10 min-w-0 flex-1 text-sm"
              aria-label="متن پیام پشتیبانی"
            />
            <Button
              type="submit"
              size="icon"
              disabled={sending || !loaded || olderView || !message.trim()}
              className="size-10 shrink-0 bg-[#C8A06A] text-[#183B56] hover:bg-[#9A7444]"
              aria-label="ارسال پیام"
            >
              {sending ? <LoaderCircle className="size-4 animate-spin" /> : <Send className="size-4" />}
            </Button>
          </div>
          <div className="mt-2 text-center">
            {waitingForSupport ? <p role="status" className="flex items-center justify-center gap-2 py-2 text-xs font-semibold text-[#183B56]">
              <Headphones className="size-4" /> {supportStatusLabels[status]}
            </p> : <button
              type="button"
              disabled={!loaded || sending}
              className="flex w-full items-center justify-center gap-2 rounded-lg py-2 text-xs font-semibold text-[#183B56] hover:bg-[#F7F5F0] disabled:opacity-50"
              onClick={() => {
                setSupportText(message.trim() || messages.findLast((item) => item.sender === 'user')?.text || '');
                setSupportName(currentUser?.name || '');
                setSupportPhoneInput(currentUser?.phoneNumber || '');
                setSupportError('');
                setSupportMode(true);
              }}
            >
              <Headphones className="size-4" />
              اتصال به پشتیبانی انسانی
            </button>}
          </div>
        </form>}
      </section>}

      {menuOpen && <div id="floating-support-menu" className="flex flex-col gap-2" aria-label="راه‌های پشتیبانی">
        {supportChannels.map(({ label, icon: Icon, href, color, unavailable }) => {
          const className = cn(supportLinkClass, color);
          const icon = <Icon className="size-5" aria-hidden="true" />;
          return href ? (
            <a key={label} href={href} target={href.startsWith('tel:') ? undefined : '_blank'} rel="noopener noreferrer" aria-label={label} title={label} className={className}>
              {icon}
            </a>
          ) : (
            <button key={label} type="button" aria-label={label} title={label} className={className} onClick={() => toast({ title: unavailable })}>
              {icon}
            </button>
          );
        })}
        <button type="button" aria-label="چت آنلاین" title="چت با پشتیبان انسانی" onClick={() => { setMenuOpen(false); setLoaded(false); setSupportMode(true); setSupportName(currentUser?.name || ''); setSupportPhoneInput(currentUser?.phoneNumber || ''); setOpen(true); }}
          className={cn(supportLinkClass, 'bg-[#C8A06A] hover:bg-[#9A7444]')}>
          <Headphones className="size-5" aria-hidden="true" />
        </button>
        <button type="button" aria-label="دستیار خودکار" title="دستیار خودکار" onClick={() => { setMenuOpen(false); setSupportMode(false); setLoaded(false); setOpen(true); }} className={cn(supportLinkClass, 'bg-[#183b56] hover:bg-[#2c526d]')}><Bot className="size-5" aria-hidden="true" /></button>
      </div>}
      <Button
        type="button"
        onClick={() => open ? setOpen(false) : setMenuOpen((current) => !current)}
        className={cn(
          'size-12 rounded-full shadow-premium-lg duration-300 motion-safe:hover:-translate-y-0.5 motion-reduce:transition-none sm:size-14',
          open || menuOpen ? 'bg-[#183B56] text-white hover:bg-[#2C526D]' : 'bg-[#C8A06A] text-[#183B56] hover:bg-[#9A7444] motion-safe:animate-pulse-glow',
          menuOpen && 'motion-safe:rotate-180',
        )}
        size="icon"
        aria-expanded={open || menuOpen}
        aria-controls={open ? 'floating-support-chat' : menuOpen ? 'floating-support-menu' : undefined}
        aria-label={open ? 'کوچک‌کردن پنجره پشتیبانی' : menuOpen ? 'بستن راه‌های پشتیبانی' : 'پشتیبانی و چت'}
      >
        {open || menuOpen ? <X className="size-6" /> : <MessageCircle className="size-6" />}
      </Button>
    </div>
  );
}
