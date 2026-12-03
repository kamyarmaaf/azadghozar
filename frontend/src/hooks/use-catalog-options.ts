import { useEffect, useState, useSyncExternalStore } from 'react';
import { useInputsChanged } from '@/hooks/use-inputs-changed';
import { fetchCatalogOptions, type CatalogOptions } from '@/lib/catalog-options';

let cache: CatalogOptions | null = null;
let pending: Promise<CatalogOptions> | null = null;
let cachedAt = 0;
const CACHE_MS = 5 * 60 * 1000;
let revision = 0;
const listeners = new Set<() => void>();
const storageKey = 'azadgozar-catalog-revision';
function reset() { cache = null; pending = null; cachedAt = 0; revision += 1; listeners.forEach(listener => listener()); }
function storage(event: StorageEvent) { if (event.key === storageKey) reset(); }
function subscribe(listener: () => void) {
  listeners.add(listener);
  if (listeners.size === 1) window.addEventListener('storage', storage);
  return () => { listeners.delete(listener); if (!listeners.size) window.removeEventListener('storage', storage); };
}
const snapshot = () => revision;
const serverSnapshot = () => 0;
export function invalidateCatalogOptions() {
  reset();
  try { window.localStorage.setItem(storageKey, `${Date.now()}:${Math.random()}`); } catch { /* This tab still refreshes when storage is disabled. */ }
}

function load(force = false): Promise<CatalogOptions> {
  if (!force && cache && Date.now() - cachedAt < CACHE_MS) return Promise.resolve(cache);
  if (!pending) {
    const version = revision;
    const request = fetchCatalogOptions()
      .then((result) => {
        if (version === revision) { cache = result; cachedAt = Date.now(); }
        return result;
      })
      .finally(() => { if (pending === request) pending = null; });
    pending = request;
  }
  return pending;
}

export function useCatalogOptions() {
  const version = useSyncExternalStore(subscribe, snapshot, serverSnapshot);
  const [data, setData] = useState<CatalogOptions | null>(cache);
  const [loading, setLoading] = useState(!cache);
  const [error, setError] = useState(false);
  const [retry, setRetry] = useState(0);
  if (useInputsChanged([version])) { setData(cache); setLoading(!cache); setError(false); }

  useEffect(() => {
    let mounted = true;
    load(retry > 0).then(
      (result) => { if (mounted && version === revision) { setData(result); setError(false); setLoading(false); } },
      () => { if (mounted && version === revision) { setError(true); setLoading(false); } },
    );
    return () => { mounted = false; };
  }, [retry, version]);

  return {
    brands: data?.brands ?? [],
    bodyTypes: data?.bodyTypes.map((item) => item.name) ?? [],
    loading,
    error,
    reload: () => { setLoading(true); setError(false); setRetry((value) => value + 1); },
  };
}
