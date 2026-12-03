'use client';

import { useInputsChanged } from '@/hooks/use-inputs-changed';
import { useEffect, useState } from 'react';
import { fetchComparisonListings, type ComparisonListing } from '@/lib/listing-api';

/** A failed read never changes the user's saved selection. */
export function useComparisonListings(ids: number[], enabled = true) {
  const [rows, setRows] = useState<ComparisonListing[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [source, setSource] = useState('');
  const [revision, setRevision] = useState(0);
  const key = `${ids.join(',')}:${revision}`;
  const idsKey = ids.join(',');
  if (useInputsChanged([idsKey, key, enabled])) {
      setRows([]);
      setError('');
      setSource(key);
      setLoading(enabled && !!idsKey);
  }
  useEffect(() => {
    const controller = new AbortController();

    if (!enabled || !idsKey) return () => controller.abort();
    void fetchComparisonListings(idsKey.split(',').map(Number), controller.signal).then(result => {
      if (!controller.signal.aborted) setRows(result);
    }).catch(reason => {
      if (!controller.signal.aborted) setError(
        (reason instanceof Error && reason.message.trim()) || 'دریافت اطلاعات مقایسه انجام نشد. دوباره تلاش کنید.',
      );
    }).finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [idsKey, key, enabled]);
  const current = enabled && source === key;
  return {
    listings: current ? rows : [], error: current ? error : '',
    loading: enabled && !!idsKey && (loading || !current),
    ready: current && !loading && !error,
    reload: () => setRevision(value => value + 1),
  };
}
