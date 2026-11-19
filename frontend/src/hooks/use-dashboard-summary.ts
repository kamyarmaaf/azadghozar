'use client';

import { useCallback, useEffect, useState } from 'react';
import { fetchDashboardSummary, type DashboardSummary } from '@/lib/dashboard-api';

export function useDashboardSummary(refreshKey = 0, enabled = true) {
  const [revision, setRevision] = useState(0);
  const [summary, setSummary] = useState<DashboardSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(async (signal?: AbortSignal) => {
    setLoading(true);
    setError('');
    try {
      const response = await fetchDashboardSummary(signal);
      if (signal?.aborted) return;
      setSummary(response);
      setError('');
    } catch (requestError) {
      if (signal?.aborted) return;
      setError(requestError instanceof Error ? requestError.message : 'دریافت آمار پنل انجام نشد.');
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    const timer = window.setTimeout(() => void load(controller.signal), 0);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [load, revision, refreshKey, enabled]);

  return { summary, loading, error, reload: () => setRevision((value) => value + 1) };
}
