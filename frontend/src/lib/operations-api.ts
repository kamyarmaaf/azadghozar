import { apiRequest, getAccessToken } from './api';
export interface Page<T> { results: T[]; count: number; next: string | null; previous?: string | null }
export interface PublicConfiguration {
  refresh_after?: number;
  settings: {
    site_name: string;
    support_phone: string;
    support_email: string;
    announcement: string;
    newsletter_enabled: boolean;
    referral_inviter_points: number;
    referral_invitee_points: number;
    profile_completion_points: number;
    auction_purchase_points: number;
    auction_sale_points: number;
    point_boost_cost: number;
    point_listing_credit_cost: number;
  };
  banners: { id: number; title: string; image_alt?: string; image: string | null; video?: string | null; target_path: string }[];
  stats: { active_listings: number; verified_businesses: number };
}
let publicRequest: Promise<PublicConfiguration> | null = null;
let publicRequestAt = 0;
let publicRequestExpiresAt = 0;
let publicSnapshot: PublicConfiguration | null = null;
const configurationListeners = new Set<() => void>();
const configurationStorageKey = 'azadgozar-public-configuration-revision';
function resetPublicConfiguration() {
  publicRequest = null; publicRequestAt = 0; publicRequestExpiresAt = 0; publicSnapshot = null;
  configurationListeners.forEach((listener) => listener());
}
function onConfigurationStorage(event: StorageEvent) {
  if (event.key === configurationStorageKey) resetPublicConfiguration();
}
export function subscribePublicConfiguration(listener: () => void) {
  configurationListeners.add(listener);
  if (typeof window !== 'undefined' && configurationListeners.size === 1) window.addEventListener('storage', onConfigurationStorage);
  return () => {
    configurationListeners.delete(listener);
    if (typeof window !== 'undefined' && configurationListeners.size === 0) window.removeEventListener('storage', onConfigurationStorage);
  };
}
export function getPublicConfiguration() {
  if (!publicRequest || Date.now() >= publicRequestExpiresAt) {
    publicRequestAt = Date.now();
    publicRequestExpiresAt = publicRequestAt + 30_000;
    const pending = apiRequest<PublicConfiguration>('/operations/public/', { cache: 'no-cache' }).then(data => {
      if (publicRequest === pending) {
        publicSnapshot = data;
        const lifetime = typeof data.refresh_after === 'number' && Number.isFinite(data.refresh_after) ? Math.max(0, Math.min(30, data.refresh_after)) : 30;
        publicRequestExpiresAt = Math.min(publicRequestAt + 30_000, Date.now() + lifetime * 1000);
      }
      return data;
    }).catch(error => {
      if (publicRequest === pending) publicRequest = null;
      throw error;
    });
    publicRequest = pending;
  }
  return publicRequest;
}
export function peekPublicConfiguration() {
  return Date.now() < publicRequestExpiresAt ? publicSnapshot : null;
}
export function recordContact(id: number) {
  if (!getAccessToken()) return Promise.resolve();
  return apiRequest(`/operations/contact/${id}/`, { method: 'POST', authenticated: true }).catch(() => undefined);
}
export function operations<T>(path: string, options: { method?: string; body?: BodyInit; signal?: AbortSignal } = {}) {
  return apiRequest<T>(`/operations/${path}`, { authenticated: true, ...options });
}

export function invalidatePublicConfiguration() {
  resetPublicConfiguration();
  if (typeof window !== 'undefined') {
    try { window.localStorage.setItem(configurationStorageKey, `${Date.now()}:${Math.random()}`); } catch { /* Storage may be disabled; this tab still refreshes. */ }
  }
}
