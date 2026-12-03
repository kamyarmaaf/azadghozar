import { apiRequest } from '@/lib/api';

export type Gateway = { provider: string; name: string; enabled: boolean; priority: number };
export type TopUp = {
  id: string;
  amount: string;
  provider: string;
  gateway_name: string;
  status: 'pending' | 'succeeded' | 'cancelled' | 'expired';
  created_at: string;
};
type Gateways = { sandbox_enabled: boolean; gateways: Gateway[] };
type Wallet = Gateways & { initial_credit: string; sandbox_credit: string; available: string; held: string; topups: TopUp[]; purchases?: { id: number; kind: string; tier?: string; term_months?: number; amount: string; created_at: string }[] };

const path = '/operations/wallet/';
export const walletApi = {
  get: (signal?: AbortSignal) => apiRequest<Wallet>(path, { authenticated: true, signal, cache: 'no-store' }),
  start: (amount: string, provider: string, id: string) => apiRequest<TopUp>(path + 'topups/', {
    method: 'POST', authenticated: true, headers: { 'Idempotency-Key': id },
    body: JSON.stringify(provider ? { amount, provider } : { amount }),
  }),
  finish: (id: string, outcome: 'success' | 'cancel') => apiRequest<TopUp>(path + 'topups/' + id + '/finish/', {
    method: 'POST', authenticated: true, body: JSON.stringify({ outcome }),
  }),
  gateways: (signal?: AbortSignal) => apiRequest<Gateways>(path + 'gateways/', { authenticated: true, signal }),
  updateGateway: (gateway: Gateway) => apiRequest<Gateways>(path + 'gateways/', {
    method: 'PATCH', authenticated: true, body: JSON.stringify(gateway),
  }),
};
