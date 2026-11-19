import type { AuthUser } from '@/lib/account-api';
import type { PageId } from '@/stores/navigation';

const dashboards = new Set<PageId>([
  'buyer-dashboard', 'seller-dashboard', 'gallery-dashboard', 'agency-dashboard',
  'expert-dashboard', 'admin-dashboard', 'smart-id-dashboard', 'org-panel',
]);
export function dashboardAccess(page: PageId, user: AuthUser | null): boolean {
  if (!dashboards.has(page)) return true;
  if (!user) return false;
  if (page === 'gallery-dashboard' || page === 'agency-dashboard') {
    return Boolean(user.businessAccess || ['gallery', 'agency'].includes(user.role));
  }
  const roles: Partial<Record<PageId, string[]>> = {
    'buyer-dashboard': ['buyer'], 'seller-dashboard': ['seller'],
    'expert-dashboard': ['expert'], 'admin-dashboard': ['admin'],
    'smart-id-dashboard': ['smart_id_operator'],
    'org-panel': ['org', 'free_zone_supervisor'],
  };
  return roles[page]?.includes(user.role) ?? false;
}
export function isDashboard(page: PageId): boolean { return dashboards.has(page); }
