import { apiRequest } from '@/lib/api';

const SUPPORT_SESSION_KEY = 'azadgozar-support-session';

export type SupportSender = 'user' | 'ai' | 'support';
export type SupportStatus = 'open' | 'waiting' | 'active' | 'closed';
export const supportStatusLabels: Record<SupportStatus, string> = { open: 'دستیار خودکار', waiting: 'در صف پشتیبانی', active: 'در حال رسیدگی پشتیبان', closed: 'گفتگو پایان یافته' };

export interface SupportState {
  conversation_id: string | null;
  status: SupportStatus;
  waiting_for_support: boolean;
  closed_at: string | null;
  closing_note: string;
}

export interface SupportMessage {
  id: number;
  sender: SupportSender;
  text: string;
  created_at: string;
}

export interface SupportChatHistory extends SupportState {
  messages: SupportMessage[];
  ai_enabled: boolean;
  has_older: boolean;
  has_more: boolean;
}

export interface SupportChatReply extends SupportMessage, SupportState {
  reply: SupportMessage | null;
  ai_enabled: boolean;
}

function createSessionId(): string {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (value) => {
    const random = crypto.getRandomValues(new Uint8Array(1))[0] % 16;
    const digit = value === 'x' ? random : (random & 0x3) | 0x8;
    return digit.toString(16);
  });
}

export function getSupportSessionId(): string {
  const current = window.localStorage.getItem(SUPPORT_SESSION_KEY);
  if (current) return current;
  const sessionId = createSessionId();
  window.localStorage.setItem(SUPPORT_SESSION_KEY, sessionId);
  return sessionId;
}

export function fetchSupportHistory(options: { signal?: AbortSignal; afterId?: number; beforeId?: number; conversationId?: string | null } = {}) {
  const params = new URLSearchParams({ session_id: getSupportSessionId() });
  if (options.afterId) params.set('after_id', String(options.afterId));
  if (options.beforeId) params.set('before_id', String(options.beforeId));
  if (options.conversationId) params.set('conversation_id', options.conversationId);
  return apiRequest<SupportChatHistory>(`/content/chat/?${params}`, {
    authenticated: true,
    signal: options.signal,
  });
}

export function requestHumanSupport(input: { name: string; phone: string; text: string; conversation_id?: string | null }) {
  return apiRequest<SupportMessage & SupportState>('/content/chat/support/', {
    method: 'POST',
    authenticated: true,
    body: JSON.stringify({ ...input, session_id: getSupportSessionId() }),
  });
}

export function sendSupportMessage(text: string, conversationId?: string | null) {
  return apiRequest<SupportChatReply>('/content/chat/', {
    method: 'POST',
    authenticated: true,
    body: JSON.stringify({ text, session_id: getSupportSessionId(), conversation_id: conversationId }),
  });
}

export function closeSupportConversation(conversationId: string) {
  return apiRequest<SupportState>('/content/chat/close/', { method: 'POST', authenticated: true,
    body: JSON.stringify({ session_id: getSupportSessionId(), conversation_id: conversationId }) });
}

export function startSupportConversation() {
  return apiRequest<SupportChatHistory>('/content/chat/start/', { method: 'POST', authenticated: true,
    body: JSON.stringify({ session_id: getSupportSessionId() }) });
}

export interface AdminSupportConversation {
  public_id: string;
  name: string;
  phone: string;
  status: SupportStatus;
  last_text: string | null;
  last_sender: SupportSender | null;
  updated_at: string;
  created_at: string;
  closing_note: string;
  closed_at: string | null;
}

export function fetchAdminSupport(page: number, status: string, query: string, signal?: AbortSignal) {
  const params = new URLSearchParams({ page: String(page), status, q: query });
  return apiRequest<{count: number; next: string | null; previous: string | null; results: AdminSupportConversation[]}>(`/content/admin/support/?${params}`, { authenticated: true, signal });
}

export function fetchAdminSupportDetail(id: string, options: { signal?: AbortSignal; beforeId?: number } = {}) {
  const query = options.beforeId ? `?before_id=${options.beforeId}` : '';
  return apiRequest<AdminSupportConversation & SupportChatHistory>(`/content/admin/support/${id}/${query}`, { authenticated: true, signal: options.signal });
}

export function adminSupportAction(id: string, action: 'reply' | 'close', data: {text?: string; closing_note?: string}) {
  return apiRequest<SupportState>(`/content/admin/support/${id}/${action}/`, {method: 'POST', authenticated: true, body: JSON.stringify(data)});
}
