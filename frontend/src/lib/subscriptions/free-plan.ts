import { apiRequest } from '@/lib/api';
export interface FreePlan {
  active: boolean; ends_at: string | null; remaining: number; listing_id: number | null;
  plan?: 'gallery'; professional?: boolean; tier?: 'standard' | 'pro' | 'agency';
  starts_at?: string | null; limit?: number; used?: number; consumed?: boolean; reserved?: boolean;
  boosts_remaining?: number; pins_remaining?: number; free_boosts?: number;
  cycle_ends_at?: string; term_months?: number;
  point_credits_remaining?: number; point_credits_used?: number;
  last_period?: { starts_at: string; ends_at: string; consumed: boolean } | null;
}
export const getFreePlan = (signal?: AbortSignal) => apiRequest<FreePlan>('/catalog/listing-plan/', { authenticated: true, signal, cache: 'no-store' });
export const activateFreePlan = (signal?: AbortSignal) => apiRequest<FreePlan>('/catalog/listing-plan/', { authenticated: true, method: 'POST', body: '{}', signal });
