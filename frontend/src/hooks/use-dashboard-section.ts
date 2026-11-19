'use client';

import { useCallback } from 'react';
import { dashboardSection, type PageId } from '@/lib/routes';
import { useNavigation } from '@/stores/navigation';

/** The URL is the source of truth, including direct visits and Back/Forward. */
export function useDashboardSection(page: PageId): [string, (section: string) => void] {
  const section = useNavigation(state => dashboardSection(page, state.pageData?.section ?? state.pageData?.tab));
  const navigateTo = useNavigation(state => state.navigateTo);
  const select = useCallback((next: string) => {
    const valid = dashboardSection(page, next);
    if (valid !== section) navigateTo(page, { section: valid });
  }, [navigateTo, page, section]);
  return [section, select];
}
