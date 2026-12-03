"use client";

import { useInputsChanged } from '@/hooks/use-inputs-changed';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Loader2, RefreshCw, Send } from 'lucide-react';
import { useAuth } from '@/stores/auth';
import { ApiError, getRealtimeAccessToken } from '@/lib/api';
import {
  fetchListingConversations, fetchListingMessages, openListingConversation, sendListingMessage,
  markListingMessagesRead, listingMessagesSocketUrl, MESSAGES_SOCKET_PROTOCOL,
  type ListingMessageEvent, type ListingConversation, type ListingMessage,
} from '@/lib/listing-messages-api';
import { mergeMessageWindow } from '@/lib/message-window';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';

function timeLabel(value: string): string {
  return new Intl.DateTimeFormat('fa-IR', { dateStyle: 'short', timeStyle: 'short', timeZone: 'Asia/Tehran' }).format(new Date(value));
}

export function ListingConversationsPanel({ listingId, initialConversation }: { listingId?: number; initialConversation?: ListingConversation }) {
  const userId = useAuth(state => state.currentUser?.id);
  return userId ? <ConversationPanel key={`${userId}:${listingId}:${initialConversation?.id}`} listingId={listingId} initialConversation={initialConversation} /> : null;
}

function ConversationPanel({ listingId, initialConversation }: { listingId?: number; initialConversation?: ListingConversation }) {
  const userId = useAuth(state => state.currentUser?.id);
  const [conversations, setConversations] = useState<ListingConversation[]>([]);
  const [selected, setSelected] = useState<ListingConversation | null>(initialConversation ?? null);
  const [listPage, setListPage] = useState(1);
  const [listNext, setListNext] = useState(false);
  const [listRevision, setListRevision] = useState(0);
  const [loadingList, setLoadingList] = useState(true);
  const [listError, setListError] = useState('');
  const [messages, setMessages] = useState<ListingMessage[]>([]);
  const messagesRef = useRef(messages);
  useEffect(() => { messagesRef.current = messages; }, [messages]);
  const [messagePage, setMessagePage] = useState(1);
  const [messageRevision, setMessageRevision] = useState(0);
  const [moreMessages, setMoreMessages] = useState(false);
  const [loadingMessages, setLoadingMessages] = useState(false);
  const [messageError, setMessageError] = useState('');
  const [hasNewMessages, setHasNewMessages] = useState(false);
  const [sendError, setSendError] = useState('');
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [readRetry, setReadRetry] = useState(0);
  const readController = useRef<AbortController | null>(null);
  const [liveStatus, setLiveStatus] = useState<'connecting' | 'connected' | 'disconnected'>('connecting');
  const selectedId = selected?.id;
  const selectedIdRef = useRef(selectedId);
  const messagePageRef = useRef(messagePage);
  const mounted = useRef(true);
  const sendLock = useRef(false);
  const pendingSend = useRef<{ conversationId: number; text: string; key: string } | null>(null);
  const refreshTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const refreshFlags = useRef({ list: false, messages: false });
  const realtimeEnabled = process.env.NEXT_PUBLIC_MESSAGES_REALTIME !== '0';
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; if (refreshTimer.current) clearTimeout(refreshTimer.current); refreshTimer.current = null; refreshFlags.current = { list: false, messages: false }; };
  }, []);
  useEffect(() => { selectedIdRef.current = selectedId; }, [selectedId]);
  useEffect(() => { messagePageRef.current = messagePage; }, [messagePage]);
  const refresh = useCallback((list: boolean, chat: boolean) => {
    refreshFlags.current.list ||= list;
    refreshFlags.current.messages ||= chat;
    if (refreshTimer.current) return;
    refreshTimer.current = setTimeout(() => {
      refreshTimer.current = null;
      if (!mounted.current) return;
      if (refreshFlags.current.list) setListRevision(value => value + 1);
      if (refreshFlags.current.messages) setMessageRevision(value => value + 1);
      refreshFlags.current = { list: false, messages: false };
    }, 300);
  }, []);

  if (useInputsChanged([listingId, listPage, listRevision])) {
      setLoadingList(true);
      setListError('');
  }
  useEffect(() => {
    const controller = new AbortController();

    const request = listingId ? openListingConversation(listingId, controller.signal) : fetchListingConversations(listPage, controller.signal);
    void request.then(data => {
      if (controller.signal.aborted) return;
      if ('results' in data) {
        setConversations(data.results); setListNext(Boolean(data.next));
        setSelected(current => data.results.find(item => item.id === current?.id) || current);
      } else { setConversations([data]); setSelected(data); }
    }).catch(reason => {
      if (controller.signal.aborted) return;
      if (reason instanceof ApiError && reason.status === 404 && listPage > 1) setListPage(page => page - 1);
      else setListError(reason instanceof Error ? reason.message : 'گفتگوها دریافت نشدند.');
    }).finally(() => { if (!controller.signal.aborted) setLoadingList(false); });
    return () => controller.abort();
  }, [listingId, listPage, listRevision]);

  if (useInputsChanged([selectedId, messagePage, messageRevision])) {
      if (selectedId) {
          setLoadingMessages(messages.length === 0);
          setMessageError('');
      }
  }
  useEffect(() => {
    if (!selectedId) return;
    const controller = new AbortController();

    const isCurrent = () => !controller.signal.aborted && selectedIdRef.current === selectedId && messagePageRef.current === messagePage;
    void fetchListingMessages(selectedId, messagePage, controller.signal).then(response => {
      if (!isCurrent()) return;
      setMessages(current => mergeMessageWindow(messagePage === 1 ? current : [], response.results));
      setMoreMessages(Boolean(response.next));
      setReadRetry(value => value + 1);
      if (messagePage === 1) setHasNewMessages(false);
    }).catch(reason => {
      if (!isCurrent()) return;
      if (reason instanceof ApiError && reason.status === 404 && messagePage > 1) setMessagePage(page => page - 1);
      else setMessageError(reason instanceof Error ? reason.message : 'پیام‌ها دریافت نشدند.');
    }).finally(() => { if (isCurrent()) setLoadingMessages(false); });
    return () => controller.abort();
  }, [selectedId, messagePage, messageRevision]);

  useEffect(() => {
    if (!userId || !realtimeEnabled) return;
    let stopped = false;
    let socket: WebSocket | null = null;
    let reconnectTimer: ReturnType<typeof setTimeout> | undefined;
    let heartbeatTimer: ReturnType<typeof setInterval> | undefined;
    let lastActivityAt = Date.now();
    let attempts = 0;
    let forceRefresh = false;
    function scheduleReconnect() {
      if (stopped) return;
      setLiveStatus('disconnected');
      reconnectTimer = setTimeout(() => void connect(), Math.min(1000 * 2 ** attempts++, 30_000));
    }
    async function connect() {
      const token = await getRealtimeAccessToken(forceRefresh);
      forceRefresh = false;
      if (stopped) return;
      if (!token) { scheduleReconnect(); return; }
      let activeSocket: WebSocket;
      try { activeSocket = new WebSocket(listingMessagesSocketUrl(), [MESSAGES_SOCKET_PROTOCOL, token]); socket = activeSocket; }
      catch { scheduleReconnect(); return; }
      activeSocket.onopen = () => {
        attempts = 0; setLiveStatus('connected'); lastActivityAt = Date.now();
        heartbeatTimer = setInterval(() => { if (Date.now() - lastActivityAt > 65_000) activeSocket.close(); }, 20_000);
        // Reconcile only the visible pages, never merge the entire missed history.
        refresh(!listingId, Boolean(selectedIdRef.current));
      };
      activeSocket.onmessage = event => {
        if (stopped) return;
        lastActivityAt = Date.now();
        try {
          const raw = JSON.parse(event.data);
          if (raw.type === 'message.read' && Number.isInteger(raw.conversation_id)) {
            if (selectedIdRef.current === raw.conversation_id) setMessages(current => current.map(message => message.sender_id !== raw.reader_id && message.id <= raw.up_to_message_id ? { ...message, read_at: raw.read_at } : message));
            if (raw.reader_id === userId) refresh(!listingId, false);
            return;
          }
          const payload = raw as ListingMessageEvent;
          if (payload.type !== 'message.created' || !Number.isInteger(payload.conversation_id) || !Number.isInteger(payload.message?.id)) return;
          if (selectedIdRef.current === payload.conversation_id) {
            if (messagePageRef.current === 1) {
              setMessages(current => mergeMessageWindow(current, [payload.message]));
              refresh(false, true);
            } else setHasNewMessages(true);
          }
          if (listingId) setConversations(current => current.map(item => item.id === payload.conversation_id ? { ...item, last_message_text: payload.message.text.slice(0, 200), last_message_at: payload.message.created_at } : item));
          refresh(!listingId, false);
        } catch { /* Ignore malformed events. */ }
      };
      activeSocket.onclose = event => {
        if (heartbeatTimer) clearInterval(heartbeatTimer);
        if (stopped) return;
        if (event.code === 4401) forceRefresh = true;
        scheduleReconnect();
      };
      activeSocket.onerror = () => activeSocket.close();
    }
    void connect();
    return () => {
      stopped = true;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      if (heartbeatTimer) clearInterval(heartbeatTimer);
      if (socket) { socket.onclose = null; socket.close(); }
    };
  }, [userId, listingId, refresh, realtimeEnabled]);

  // Passenger/WSGI hosts have no WebSocket server. Refresh only visible pages,
  // keep history bounded, pause hidden tabs and cancel pending reads on exit.
  useEffect(() => {
    if (!userId || (realtimeEnabled && liveStatus === 'connected')) return;
    const timer = setInterval(() => {
      if (document.visibilityState !== 'visible' || loadingList || loadingMessages || sendLock.current) return;
      refresh(!listingId, Boolean(selectedIdRef.current));
    }, 10_000);
    return () => clearInterval(timer);
  }, [userId, realtimeEnabled, liveStatus, listingId, loadingList, loadingMessages, refresh]);

  function selectConversation(item: ListingConversation) {
    if (selectedIdRef.current === item.id) return;
    selectedIdRef.current = item.id; messagePageRef.current = 1;
    setSelected(item); setMessages([]); setDraft(''); setMessageError(''); setSendError(''); setMoreMessages(false);
    setMessagePage(1); setHasNewMessages(false); setLoadingMessages(true);
  }
  function changeMessagePage(page: number) {
    messagePageRef.current = page; setMessagePage(page); setMessages([]); setLoadingMessages(true);
  }
  async function send() {
    const text = draft.trim();
    const conversationId = selectedIdRef.current;
    if (!conversationId || !text || sendLock.current || loadingMessages) return;
    sendLock.current = true;
    if (pendingSend.current?.conversationId !== conversationId || pendingSend.current.text !== text) pendingSend.current = { conversationId, text, key: crypto.randomUUID() };
    const pending = pendingSend.current;
    setSending(true); setSendError('');
    try {
      const message = await sendListingMessage(conversationId, text, pending.key);
      if (pendingSend.current === pending) pendingSend.current = null;
      if (!mounted.current || selectedIdRef.current !== conversationId) return;
      setDraft(current => current.trim() === text ? '' : current);
      if (messagePageRef.current === 1) setMessages(current => mergeMessageWindow(current, [message]));
      else changeMessagePage(1);
      refresh(!listingId, true);
    } catch (reason) {
      if (mounted.current && selectedIdRef.current === conversationId) setSendError(reason instanceof Error ? reason.message : 'ارسال پیام انجام نشد.');
    } finally { sendLock.current = false; if (mounted.current) setSending(false); }
  }
  useEffect(() => {
    const retry = () => { if (document.visibilityState === 'visible') setReadRetry(value => value + 1); };
    window.addEventListener('focus', retry); document.addEventListener('visibilitychange', retry);
    return () => { window.removeEventListener('focus', retry); document.removeEventListener('visibilitychange', retry); };
  }, []);
  useEffect(() => {
    const controller = new AbortController();
    readController.current = controller;
    return () => {
      controller.abort();
      if (readController.current === controller) readController.current = null;
    };
  }, [selectedId, userId]);
  const unread = messages.filter(message => message.sender_id !== userId && !message.read_at);
  const readThrough = unread.length ? Math.max(...unread.map(message => message.id)) : 0;
  useEffect(() => {
    if (!selectedId || !readThrough || document.visibilityState !== 'visible' || !document.hasFocus()) return;
    const controller = readController.current;
    if (!controller || controller.signal.aborted) return;
    const timer = setTimeout(() => {
      void markListingMessagesRead(selectedId, readThrough, controller.signal).then(receipt => {
        if (controller.signal.aborted || selectedIdRef.current !== selectedId) return;
        setMessages(current => current.map(message => message.sender_id !== userId && message.id <= readThrough ? { ...message, read_at: receipt.read_at } : message));
        if (listingId && messagePageRef.current === 1) setConversations(current => current.map(item => item.id === selectedId ? { ...item, unread_count: 0 } : item));
        refresh(!listingId, false);
      }).catch(() => {});
    }, 200);
    // A WebSocket acknowledgement clears unread messages before the HTTP
    // response can finish. Cancel writes only when leaving this conversation.
    return () => clearTimeout(timer);
  }, [selectedId, readThrough, readRetry, userId, listingId, refresh]);

  return <div className="grid min-h-80 gap-4 md:grid-cols-[240px_minmax(0,1fr)]" dir="rtl">
    <section aria-label="فهرست گفتگوها" className="max-h-[480px] space-y-2 overflow-y-auto border-b pb-3 md:border-b-0 md:border-l md:pl-3">
      <h2 className="mb-1 text-sm font-bold">گفتگوهای آگهی‌ها</h2>
      <p role="status" className={`mb-3 text-xs ${liveStatus === 'connected' ? 'text-emerald-600' : 'text-muted-foreground'}`}>{!realtimeEnabled ? 'پیام‌ها هر ۱۰ ثانیه به‌روزرسانی می‌شوند' : liveStatus === 'connected' ? '● پیام‌های زنده فعال است' : liveStatus === 'connecting' ? 'در حال اتصال زنده...' : 'اتصال زنده قطع است؛ در حال تلاش دوباره'}</p>
      {loadingList && <p role="status" className="flex items-center gap-2 text-xs"><Loader2 className="size-4 animate-spin" />در حال دریافت...</p>}
      {listError && <p role="alert" className="text-xs text-destructive">{listError}</p>}
      {!loadingList && !listError && !conversations.length && <p className="text-xs text-muted-foreground">هنوز گفتگویی ندارید.</p>}
      {!listError && conversations.map(item => <button data-conversation-id={item.id} aria-pressed={selectedId === item.id} key={item.id} type="button" onClick={() => selectConversation(item)} className={`w-full rounded-xl border p-3 text-right text-xs ${selectedId === item.id ? 'border-primary bg-primary/5' : 'hover:bg-muted/50'}`}>
        <span className="block font-semibold">{item.listing_title}</span>
        {item.unread_count > 0 && <span className="mt-1 inline-block rounded-full bg-primary px-2 py-0.5 text-primary-foreground" aria-label="پیام خوانده‌نشده">{item.unread_count.toLocaleString('fa-IR')} خوانده‌نشده</span>}
        <span className="mt-1 block text-muted-foreground">{item.other_party_name}</span><span className="mt-2 block truncate text-muted-foreground">{item.last_message_text || 'گفتگو را شروع کنید'}</span>
      </button>)}
      {listError && <Button variant="ghost" size="sm" disabled={loadingList} onClick={() => setListRevision(value => value + 1)}>تلاش دوباره</Button>}
      {!listingId && <nav aria-label="صفحه‌بندی گفتگوها" className="flex items-center justify-between gap-2 pt-2">
        <Button variant="outline" size="sm" disabled={loadingList || listPage === 1} onClick={() => { setLoadingList(true); setConversations([]); setListPage(page => page - 1); }}>قبلی</Button>
        <span className="text-xs">صفحه {listPage.toLocaleString('fa-IR')}</span>
        <Button variant="outline" size="sm" disabled={loadingList || !listNext || Boolean(listError)} onClick={() => { setLoadingList(true); setConversations([]); setListPage(page => page + 1); }}>بعدی</Button>
      </nav>}
    </section>
    <section aria-label="پیام‌های گفتگو" className="flex min-w-0 flex-col">
      {!selected ? <p className="m-auto text-center text-sm text-muted-foreground">برای مشاهده پیام‌ها یک گفتگو انتخاب کنید.</p> : <>
        <div className="mb-2 flex items-center justify-between gap-2 border-b pb-2"><div><p className="text-sm font-semibold">{selected.listing_title}</p><p className="text-xs text-muted-foreground">{selected.other_party_name}</p></div><Button type="button" size="icon" variant="ghost" disabled={loadingMessages} onClick={() => setMessageRevision(value => value + 1)} aria-label="به‌روزرسانی پیام‌ها"><RefreshCw className="size-4" /></Button></div>
        <nav aria-label="صفحه‌بندی پیام‌ها" className="flex flex-wrap items-center justify-between gap-2">
          <Button variant="ghost" size="sm" disabled={!moreMessages || loadingMessages} onClick={() => changeMessagePage(messagePage + 1)}>پیام‌های قدیمی‌تر</Button>
          <span className="text-xs">صفحه {messagePage.toLocaleString('fa-IR')}</span>
          <Button variant="ghost" size="sm" disabled={messagePage === 1 || loadingMessages} onClick={() => changeMessagePage(messagePage - 1)}>پیام‌های جدیدتر</Button>
        </nav>
        {messagePage > 1 && <Button variant="outline" size="sm" onClick={() => changeMessagePage(1)}>{hasNewMessages ? 'پیام جدید؛ نمایش جدیدترین' : 'نمایش جدیدترین پیام‌ها'}</Button>}
        <div aria-label="متن پیام‌های صفحه" className="max-h-[340px] min-h-48 flex-1 space-y-3 overflow-y-auto py-3">
          {loadingMessages && <p role="status" className="text-xs text-muted-foreground">در حال دریافت پیام‌ها...</p>}
          {messageError && <p role="alert" className="text-xs text-destructive">{messageError}</p>}
          {!loadingMessages && !messages.length && !messageError && <p className="text-xs text-muted-foreground">هنوز پیامی ارسال نشده است.</p>}
          {messages.map(message => <div data-message-id={message.id} key={message.id} className={`max-w-[85%] rounded-xl p-3 text-sm ${message.sender_id === userId ? 'ml-auto bg-primary text-primary-foreground' : 'mr-auto bg-muted'}`}><p className="whitespace-pre-wrap break-words">{message.text}</p><p className="mt-1 text-[10px] opacity-70">{timeLabel(message.created_at)}{message.sender_id === userId ? (message.read_at ? ' · خوانده شد' : ' · ارسال شد') : ''}</p></div>)}
        </div>
        {sendError && <p role="alert" className="text-xs text-destructive">{sendError}</p>}
        <form onSubmit={event => { event.preventDefault(); void send(); }} className="mt-3 flex items-end gap-2 border-t pt-3"><Textarea value={draft} onChange={event => setDraft(event.target.value)} maxLength={2000} placeholder="متن پیام را بنویسید..." rows={2} aria-label="متن پیام" /><Button type="submit" disabled={sending || loadingMessages || !draft.trim()}>{sending ? <Loader2 className="size-4 animate-spin" /> : <Send className="size-4" />} ارسال</Button></form>
      </>}
    </section>
  </div>;
}
