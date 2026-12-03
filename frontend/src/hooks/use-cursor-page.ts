import { useInputsChanged } from '@/hooks/use-inputs-changed';
import { useCallback, useEffect, useState } from 'react';
import type { CursorPage } from '@/lib/business-api';

/** Keep one server page in memory and cancel requests when its owner changes. */
export function useCursorPage<T>(fetchPage: (url: string | null, signal: AbortSignal) => Promise<CursorPage<T>>, enabled = true, debounceMs = 0) {
  const [items, setItems] = useState<T[]>([]);
  const [next, setNext] = useState<string | null>(null);
  const [previous, setPrevious] = useState<string | null>(null);
  const [cursor, setCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(enabled);
  const [error, setError] = useState('');
  const [revision, setRevision] = useState(0);
  const reset = useCallback(() => { setCursor(null); setNext(null); setPrevious(null); setItems([]); setError(''); setLoading(true); setRevision(value => value + 1); }, []);
  const reload = useCallback(() => { setLoading(true); setRevision(value => value + 1); }, []);
  const changePage = (url: string | null) => {
    if (!url || loading) return;
    setLoading(true); setError(''); setCursor(url);
    // Also allow retrying a failed cursor selected from the previous page.
    setRevision(value => value + 1);
  };
  if (useInputsChanged([fetchPage, cursor, enabled, debounceMs, revision])) {
      if (!(!enabled)) {
          setLoading(true);
          setError('');
      }
  }
  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();

    const timer = window.setTimeout(() => {
      void fetchPage(cursor, controller.signal).then(page => {
        if (controller.signal.aborted) return;
        setItems(page.results); setNext(page.next); setPrevious(page.previous);
      }).catch(failure => {
        if (!controller.signal.aborted) setError(failure instanceof Error ? failure.message : 'دریافت صفحه انجام نشد.');
      }).finally(() => { if (!controller.signal.aborted) setLoading(false); });
    }, cursor ? 0 : debounceMs);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [fetchPage, cursor, enabled, debounceMs, revision]);
  return { items, setItems, next, previous, loading, error, reset, reload, changePage };
}
