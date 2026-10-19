'use client';

import { useCallback, useEffect, useState } from 'react';

/** Published CMS content; never replace an error with sample business data. */
export function usePublishedPage<T>(load: (signal?: AbortSignal) => Promise<T>) {
  const [data, setData] = useState<T | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [version, setVersion] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal)
      .then((result) => {
        if (!controller.signal.aborted) setData(result);
      })
      .catch((reason) => {
        if (!controller.signal.aborted) {
          setError(reason instanceof Error ? reason.message : 'دریافت اطلاعات انجام نشد.');
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [load, version]);

  const reload = useCallback(() => {
    setLoading(true);
    setError('');
    setVersion((value) => value + 1);
  }, []);

  return { data, loading, error, reload };
}
