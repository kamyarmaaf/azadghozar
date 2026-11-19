'use client';

import { create } from 'zustand';
import { operations, type Page } from '@/lib/operations-api';

export interface Notice { id: number; title: string; is_read: boolean; created_at: string; auction_id?: number | null; listing_id?: number | null }
interface NotificationState {
  items: Notice[];
  page: number;
  nextPage: number | null;
  previousPage: number | null;
  loaded: boolean;
  loading: boolean;
  unreadCount: number | null;
  countLoading: boolean;
  error: string;
  mutatingIds: number[];
  load: (page?: number) => Promise<void>;
  refreshCount: (force?: boolean) => Promise<void>;
  mark: (id: number) => Promise<void>;
  markAll: () => Promise<void>;
  cancelList: () => void;
  cancelRequests: () => void;
  reset: () => void;
}
const initial = {
  items: [] as Notice[], page: 1, previousPage: null as number | null, nextPage: null as number | null, loaded: false, loading: false,
  unreadCount: null as number | null, countLoading: false, error: '', mutatingIds: [] as number[],
};
let session = 0;
let revision = 0;
let counterRequest = 0;
let lastCountAt = 0;
let listRequest = 0;
let listController: AbortController | null = null;
let countController: AbortController | null = null;
const message = (error: unknown) => error instanceof Error ? error.message : 'دریافت اعلان‌ها انجام نشد.';

export const useNotifications = create<NotificationState>((set, get) => ({
  ...initial,
  cancelList: () => {
    listRequest++;
    listController?.abort();
    listController = null;
    set({ loading: false });
  },
  cancelRequests: () => {
    get().cancelList();
    countController?.abort();
    countController = null;
    counterRequest++;
    set({ countLoading: false });
  },
  load: async (page = 1) => {
    if (get().mutatingIds.length || !Number.isInteger(page) || page < 1) return;
    listController?.abort();
    const controller = new AbortController();
    listController = controller;
    const request = ++listRequest;
    const version = session;
    const snapshot = revision;
    set({ loading: true, error: '', items: [], page, nextPage: null, previousPage: page > 1 ? page - 1 : null });
    try {
      const data = await operations<Page<Notice>>('notifications/?page=' + page, { signal: controller.signal });
      if (controller.signal.aborted || request !== listRequest || version !== session || snapshot !== revision) return;
      set({ items: data.results, nextPage: data.next ? page + 1 : null, previousPage: data.previous ? page - 1 : null, loaded: true });
    } catch (error) {
      if (controller.signal.aborted || request !== listRequest || version !== session || snapshot !== revision) return;
      if (typeof error === 'object' && error !== null && 'status' in error && error.status === 404 && page > 1) {
        await get().load(page - 1);
      } else set({ error: message(error) });
    } finally {
      if (version === session && request === listRequest && !controller.signal.aborted) set({ loading: false });
    }
  },
  refreshCount: async (force = false) => {
    if (!force && (get().countLoading || Date.now() - lastCountAt < 30_000)) return;
    const version = session;
    const snapshot = revision;
    countController?.abort();
    const controller = new AbortController();
    countController = controller;
    const request = ++counterRequest;
    set({ countLoading: true });
    try {
      const data = await operations<{ unread_count: number }>('notifications/unread-count/', { signal: controller.signal });
      if (controller.signal.aborted || version !== session || snapshot !== revision || request !== counterRequest) return;
      lastCountAt = Date.now();
      set({ unreadCount: data.unread_count });
    } catch (error) {
      if (!controller.signal.aborted && version === session && request === counterRequest) set({ error: message(error) });
    } finally {
      if (version === session && request === counterRequest) set({ countLoading: false });
    }
  },
  mark: async (id) => {
    if (get().mutatingIds.includes(id) || get().mutatingIds.includes(0)) return;
    const version = session;
    get().cancelList();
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
    get().cancelList();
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
  reset: () => { get().cancelRequests(); session++; revision++; counterRequest++; lastCountAt = 0; set(initial); },
}));
