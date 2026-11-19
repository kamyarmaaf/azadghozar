import { API_BASE_URL, apiRequest } from '@/lib/api';

export const MESSAGES_SOCKET_PROTOCOL = 'azadgozar-chat-v1';

export function listingMessagesSocketUrl(): string {
  const url = new URL(process.env.NEXT_PUBLIC_WS_BASE_URL || API_BASE_URL);
  if (url.protocol === 'https:') url.protocol = 'wss:';
  else if (url.protocol === 'http:') url.protocol = 'ws:';
  url.pathname = '/ws/catalog/messages/';
  url.search = '';
  url.hash = '';
  return url.toString();
}

export interface ListingMessageEvent {
  type: 'message.created';
  conversation_id: number;
  message: ListingMessage;
}

export interface ListingConversation {
  id: number;
  listing_id: number | null;
  listing_title: string;
  buyer_id: number;
  owner_id: number;
  other_party_name: string;
  last_message_text: string;
  last_message_at: string | null;
  created_at: string;
  unread_count: number;
}

export interface ListingMessage {
  id: number;
  sender_id: number;
  text: string;
  created_at: string;
  read_at: string | null;
  client_message_id: string | null;
}

export interface Paginated<T> {
  count: number;
  next: string | null;
  previous: string | null;
  results: T[];
}

export function openListingConversation(listingId: number, signal?: AbortSignal) {
  return apiRequest<ListingConversation>('/catalog/conversations/', {
    method: 'POST',
    authenticated: true,
    body: JSON.stringify({ listing_id: listingId }),
    signal,
  });
}

export function fetchListingConversations(page = 1, signal?: AbortSignal, pageSize = 20) {
  return apiRequest<Paginated<ListingConversation>>(`/catalog/conversations/?page=${page}&page_size=${pageSize}`, { authenticated: true, signal });
}

export function fetchListingMessages(conversationId: number, page = 1, signal?: AbortSignal) {
  return apiRequest<Paginated<ListingMessage>>(`/catalog/conversations/${conversationId}/messages/?page=${page}&page_size=50`, { authenticated: true, signal });
}

export function sendListingMessage(conversationId: number, text: string, clientMessageId: string) {
  return apiRequest<ListingMessage>(`/catalog/conversations/${conversationId}/messages/`, {
    method: 'POST',
    authenticated: true,
    body: JSON.stringify({ text, client_message_id: clientMessageId }),
  });
}

export function markListingMessagesRead(conversationId: number, upToMessageId: number, signal?: AbortSignal) {
  return apiRequest<{ read_at: string; up_to_message_id: number }>(`/catalog/conversations/${conversationId}/read/`, {
    method: 'POST', authenticated: true, signal,
    body: JSON.stringify({ up_to_message_id: upToMessageId }),
  });
}
