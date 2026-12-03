'use client';

import { useInputsChanged } from '@/hooks/use-inputs-changed';
import { useEffect, useState } from 'react';
import { useAuth } from '@/stores/auth';
import { useFavorites } from '@/stores/favorites';
import { ApiError, getAuthSessionVersion } from '@/lib/api';
import { fetchListingFavorites, type PaginatedFavorites } from '@/lib/listing-api';

export function useFavoriteStatuses(ids: number[]) {
  const userId = useAuth(state => state.currentUser?.id);
  const hydrated = useAuth(state => state._hasHydrated);
  const revision = useFavorites(state => state.revision);
  const check = useFavorites(state => state.checkFavorites);
  const key = [...new Set(ids)].filter(id => Number.isSafeInteger(id) && id > 0).join(',');
  useEffect(() => {
    if (!hydrated || !userId || !key) return;
    const controller = new AbortController();
    const requested = key.split(',').map(Number);
    void (async () => {
      for (let start = 0; start < requested.length && !controller.signal.aborted; start += 100) {
        await check(requested.slice(start, start + 100), controller.signal);
      }
    })().catch(() => undefined);
    return () => controller.abort();
  }, [userId, hydrated, key, revision, check]);
}

export function useFavoritePage(enabled = true, pageSize = 12) {
  const userId = useAuth(state => state.currentUser?.id);
  const hydrated = useAuth(state => state._hasHydrated);
  const revision = useFavorites(state => state.revision);
  const remember = useFavorites(state => state.rememberFavorites);
  const remove = useFavorites(state => state.removeFavorite);
  const [page, setPage] = useState(1);
  const [data, setData] = useState<PaginatedFavorites | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);
  // Tag rows with their source so even the render before effect cleanup cannot expose an old account/page.
  const [source, setSource] = useState('');
  const key = `${userId}:${page}:${pageSize}:${revision}:${retry}`;
  if (useInputsChanged([userId, enabled, pageSize])) {
      setPage(1);
  }
  if (useInputsChanged([key, page, pageSize, hydrated, userId, enabled, remember])) {
      setData(null);
      setError('');
      setLoading(true);
      setSource(key);
  }
  useEffect(() => {
    const controller = new AbortController();
    const session = getAuthSessionVersion();

    if (hydrated && userId && enabled) {
      void fetchListingFavorites(page, controller.signal, pageSize).then(result => {
        if (controller.signal.aborted || session !== getAuthSessionVersion()) return;
        setData(result); remember(result.results.map(item => item.listing.id));
      }).catch(reason => {
        if (controller.signal.aborted || session !== getAuthSessionVersion()) return;
        if (reason instanceof ApiError && reason.status === 404 && page > 1) setPage(1);
        else setError((reason instanceof Error && reason.message.trim()) || 'دریافت علاقه‌مندی‌ها انجام نشد. دوباره تلاش کنید.');
      }).finally(() => {
        if (!controller.signal.aborted && session === getAuthSessionVersion()) setLoading(false);
      });
    }
    return () => controller.abort();
  }, [key, page, pageSize, hydrated, userId, enabled, remember]);
  const visible = enabled && source === key && userId ? data : null;
  return {
    page, setPage, data: visible, listings: visible?.results.map(item => item.listing) ?? [],
    loading: loading || source !== key, error: source === key ? error : '',
    reload: () => setRetry(value => value + 1),
    removeFavorite: async (id: number) => {
      const session = getAuthSessionVersion();
      await remove(id);
      if (session === getAuthSessionVersion() && visible?.results.length === 1 && page > 1) setPage(page - 1);
    },
  };
}
