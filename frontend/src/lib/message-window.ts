import type { ListingMessage } from './listing-messages-api';

export const MESSAGE_PAGE_SIZE = 50;
/** Realtime updates must not grow a conversation window indefinitely. */
export function mergeMessageWindow(current: ListingMessage[], incoming: ListingMessage[]): ListingMessage[] {
  const byId = new Map(current.map(message => [message.id, message]));
  for (const message of incoming) {
    byId.set(message.id, { ...message, read_at: message.read_at || byId.get(message.id)?.read_at || null });
  }
  return [...byId.values()].sort((a, b) => a.id - b.id).slice(-MESSAGE_PAGE_SIZE);
}
