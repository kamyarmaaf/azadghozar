import type { PageId } from '@/stores/navigation';

// Keep this list aligned with the actual backend integrations. Unfinished routes
// must not show mock people, prices, activity or successful transactions.
export const upcomingPages: Partial<Record<PageId, { title: string; detail: string }>> = {};

export function isUpcomingPage(page: PageId): boolean {
  return page in upcomingPages;
}
