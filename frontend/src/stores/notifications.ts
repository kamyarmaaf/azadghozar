'use client';

import { create } from 'zustand';
import { operations, type Page } from '@/lib/operations-api';

export interface Notice { id: number; title: string; is_read: boolean; created_at: string }
interface NotificationState {
  items: Notice[];
  nextPage: number | null;
  loaded: boolean;
  loading: boolean;
  unreadCount: number | null;
  countLoading: boolean;
  error: string;
  mutatingIds: number[];
  load: (reset?: boolean) => Promise<void>;
  refreshCount: (force?: boolean) => Promise<void>;
  mark: (id: number) => Promise<void>;
  markAll: () => Promise<void>;
  reset: () => void;
}
const initial = {
  items: [] as Notice[], nextPage: null as number | null, loaded: false, loading: false,
  unreadCount: null as number | null, countLoading: false, error: '', mutatingIds: [] as number[],
};
let session = 0;
let revision = 0;
let counterRequest = 0;
let lastCountAt = 0;
const message = (error: unknown) => error instanceof Error ? error.message : 'دریافت اعلان‌ها انجام نشد.';

export const useNotifications = create<NotificationState>((set, get) => ({
  ...initial,
  load: async (reset = true) => {
    if (get().loading) return;
    const page = reset ? 1 : get().nextPage;
    if (!page) return;
    const version = session;
    const snapshot = revision;
    set({ loading: true, error: '' });
    try {
      const data = await operations<Page<Notice>>('notifications/?page=' + page);
      if (version !== session || snapshot !== revision) return;
      set((current) => {
        const notices = new Map((reset ? [] : current.items).map((notice) => [notice.id, notice]));
        for (const notice of data.results) notices.set(notice.id, notice);
        return { items: [...notices.values()].sort((a, b) => b.id - a.id), nextPage: data.next ? page + 1 : null, loaded: true };
      });
    } catch (error) {
      if (version === session) set({ error: message(error) });
    } finally {
      if (version === session) set({ loading: false });
    }
  },
  refreshCount: async (force = false) => {
    if (!force && (get().countLoading || Date.now() - lastCountAt < 30_000)) return;
    const version = session;
    const snapshot = revision;
    const request = ++counterRequest;
    set({ countLoading: true });
    try {
      const data = await operations<{ unread_count: number }>('notifications/unread-count/');
      if (version !== session || snapshot !== revision || request !== counterRequest) return;
      lastCountAt = Date.now();
      set({ unreadCount: data.unread_count });
    } catch (error) {
      if (version === session && request === counterRequest) set({ error: message(error) });
    } finally {
      if (version === session && request === counterRequest) set({ countLoading: false });
    }
  },
  mark: async (id) => {
    if (get().mutatingIds.includes(id) || get().mutatingIds.includes(0)) return;
    const version = session;
    revision++;
    set((current) => ({ mutatingIds: [...current.mutatingIds, id], error: '' }));
    try {
      await operations('notifications/' + id + '/', { method: 'PATCH', body: JSON.stringify({ is_read: true }) });
      if (version !== session) return;
      set((current) => ({
        items: current.items.map((notice) => notice.id === id ? { ...notice, is_read: true } : notice),
        unreadCount: current.unreadCount === null ? null : Math.max(0, current.unreadCount - (current.items.some((notice) => notice.id === id && !notice.is_read) ? 1 : 0)),
      }));
    } catch (error) {
      if (version === session) set({ error: message(error) });
    } finally {
      if (version === session) {
        revision++;
        set((current) => ({ mutatingIds: current.mutatingIds.filter((value) => value !== id) }));
        await get().refreshCount(true);
      }
    }
  },
  markAll: async () => {
    if (get().mutatingIds.length || !get().items.length) return;
    const version = session;
    const through = Math.max(...get().items.map((notice) => notice.id));
    revision++;
    set({ mutatingIds: [0], error: '' });
    try {
      await operations('notifications/read-all/', { method: 'PATCH', body: JSON.stringify({ up_to_id: through }) });
      if (version !== session) return;
      set((current) => ({ items: current.items.map((notice) => notice.id <= through ? { ...notice, is_read: true } : notice) }));
    } catch (error) {
      if (version === session) set({ error: message(error) });
    } finally {
      if (version === session) {
        revision++;
        set({ mutatingIds: [] });
        await get().refreshCount(true);
      }
    }
  },
  reset: () => { session++; revision++; counterRequest++; lastCountAt = 0; set(initial); },
}));
