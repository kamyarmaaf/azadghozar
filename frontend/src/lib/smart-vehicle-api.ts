import { API_BASE_URL, ApiError, apiRequest, getAuthSessionVersion, getRealtimeAccessToken } from '@/lib/api';
import { withRequestTimeout } from '@/lib/request-timeout';

export interface PrivateVehicle {
  id: string; brand: string; model: string; year: number; mileage: number;
  color: string; fuel: string; transmission: string; body_type: string; notes: string;
  version: number; created_at: string; updated_at: string;
}
export type VehicleInput = Pick<PrivateVehicle, 'brand' | 'model' | 'year' | 'mileage' | 'color' | 'fuel' | 'transmission' | 'body_type' | 'notes'>;
export interface VehicleService {
  id: string; title: string; performed_on: string; mileage: number | null; cost: number | null; notes: string; created_at: string;
}
export interface VehicleDocument {
  id: string; title: string; original_name: string; content_type: string; size: number; created_at: string;
}
export interface VehicleHistory {
  id: number; action: string; title: string; changes: Record<string, unknown>; created_at: string;
}
export interface PrivatePage<T> { count: number; next: string | null; previous: string | null; results: T[] }
export interface OperatorGrant {
  id: string; vehicle: string; vehicle_label: string; owner_name: string; operator: number; operator_name: string;
  allow_services: boolean; allow_documents: boolean; expires_at: string; revoked_at: string | null;
  reviewed_at: string | null; created_at: string; active: boolean;
}
export interface OperatorReview { id: string; body: string; vehicle_version: number; created_at: string }
const root = '/smart-vehicles/vehicles/';
async function request<T>(path: string, options: Parameters<typeof apiRequest>[1] = {}): Promise<T> {
  const session = getAuthSessionVersion();
  const result = await apiRequest<T>(path, { ...options, authenticated: true, cache: 'no-store' });
  if (session !== getAuthSessionVersion()) throw new Error('حساب کاربری تغییر کرده است؛ پرونده را دوباره باز کنید.');
  return result;
}
export const vehicleApi = {
  list: (page: number, signal: AbortSignal) => request<PrivatePage<PrivateVehicle>>(`${root}?page=${page}`, { signal }),
  get: (id: string, signal?: AbortSignal) => request<PrivateVehicle>(`${root}${encodeURIComponent(id)}/`, { signal }),
  create: (body: VehicleInput, key: string) => request<PrivateVehicle>(root, { method: 'POST', headers: { 'Idempotency-Key': key }, body: JSON.stringify(body) }),
  update: (id: string, body: VehicleInput, version: number) => request<PrivateVehicle>(`${root}${id}/`, { method: 'PATCH', body: JSON.stringify({ ...body, version }) }),
  remove: (id: string) => request<void>(`${root}${id}/`, { method: 'DELETE' }),
  services: (id: string, page: number, signal: AbortSignal) => request<PrivatePage<VehicleService>>(`${root}${id}/services/?page=${page}`, { signal }),
  saveService: (id: string, body: Omit<VehicleService, 'id' | 'created_at'>, key: string, serviceId?: string) => request<VehicleService>(`${root}${id}/services/${serviceId ? `${serviceId}/` : ''}`, { method: serviceId ? 'PATCH' : 'POST', headers: { 'Idempotency-Key': key }, body: JSON.stringify(body) }),
  removeService: (id: string, serviceId: string) => request<void>(`${root}${id}/services/${serviceId}/`, { method: 'DELETE' }),
  documents: (id: string, page: number, signal: AbortSignal) => request<PrivatePage<VehicleDocument>>(`${root}${id}/documents/?page=${page}`, { signal }),
  upload: (id: string, body: FormData, key: string) => request<VehicleDocument>(`${root}${id}/documents/`, { method: 'POST', headers: { 'Idempotency-Key': key }, body }),
  removeDocument: (id: string, doc: string) => request<void>(`${root}${id}/documents/${doc}/`, { method: 'DELETE' }),
  history: (id: string, page: number, signal: AbortSignal) => request<PrivatePage<VehicleHistory>>(`${root}${id}/history/?page=${page}`, { signal }),
};

const operatorRoot = '/smart-vehicles/operator/records/';
export const operatorApi = {
  grants: (id: string, page: number, signal: AbortSignal) => request<PrivatePage<OperatorGrant>>(`${root}${id}/grants/?page=${page}`, { signal }),
  preview: (id: string, operator: string, signal: AbortSignal) => request<{ id: number; name: string }>(`${root}${id}/grants/operator-preview/?operator=${encodeURIComponent(operator)}`, { signal }),
  grant: (id: string, body: { operator: number; days: number; allow_services: boolean; allow_documents: boolean; confirmed: boolean }, key: string) => request<OperatorGrant>(`${root}${id}/grants/`, { method: 'POST', headers: { 'Idempotency-Key': key }, body: JSON.stringify(body) }),
  revoke: (id: string, grant: string) => request<OperatorGrant>(`${root}${id}/grants/${grant}/revoke/`, { method: 'POST' }),
  ownerReviews: (id: string, grant: string, page: number, signal: AbortSignal) => request<PrivatePage<OperatorReview>>(`${root}${id}/grants/${grant}/reviews/?page=${page}`, { signal }),
  records: (page: number, q: string, state: string, signal: AbortSignal) => request<PrivatePage<OperatorGrant>>(`${operatorRoot}?${new URLSearchParams({ page: String(page), q, status: state })}`, { signal }),
  record: (grant: string, signal: AbortSignal) => request<{ grant: OperatorGrant; vehicle: PrivateVehicle }>(`${operatorRoot}${grant}/`, { signal }),
  services: (grant: string, page: number, signal: AbortSignal) => request<PrivatePage<VehicleService>>(`${operatorRoot}${grant}/services/?page=${page}`, { signal }),
  documents: (grant: string, page: number, signal: AbortSignal) => request<PrivatePage<VehicleDocument>>(`${operatorRoot}${grant}/documents/?page=${page}`, { signal }),
  reviews: (grant: string, page: number, signal: AbortSignal) => request<PrivatePage<OperatorReview>>(`${operatorRoot}${grant}/reviews/?page=${page}`, { signal }),
  review: (grant: string, body: string, key: string) => request<OperatorReview>(`${operatorRoot}${grant}/reviews/`, { method: 'POST', headers: { 'Idempotency-Key': key }, body: JSON.stringify({ body }) }),
};
export function downloadPrivateDocument(vehicle: string, doc: VehicleDocument): Promise<void> {
  return downloadDocument(`${root}${vehicle}/documents/${doc.id}/download/`, doc);
}
export function downloadOperatorDocument(grant: string, doc: VehicleDocument): Promise<void> {
  return downloadDocument(`${operatorRoot}${grant}/documents/${doc.id}/download/`, doc);
}
async function downloadDocument(endpoint: string, doc: VehicleDocument): Promise<void> {
  const session = getAuthSessionVersion();
  const path = `${API_BASE_URL}${endpoint}`;
  let token = await getRealtimeAccessToken();
  if (!token || session !== getAuthSessionVersion()) throw new Error('برای دریافت مدرک دوباره وارد حساب شوید.');
  const send = () => withRequestTimeout(async signal => {
    const response = await fetch(path, { signal, cache: 'no-store', headers: { Authorization: `Bearer ${token}` } });
    return { response, blob: response.ok ? await response.blob() : null };
  }, 30_000);
  let result = await send();
  if (result.response.status === 401) {
    token = await getRealtimeAccessToken(true);
    if (!token || session !== getAuthSessionVersion()) throw new Error('نشست شما منقضی شده است.');
    result = await send();
  }
  if (session !== getAuthSessionVersion()) throw new Error('حساب کاربری تغییر کرده است.');
  if (!result.response.ok || !result.blob) throw new ApiError('دریافت مدرک انجام نشد.', result.response.status, null);
  const url = URL.createObjectURL(result.blob);
  const link = document.createElement('a');
  link.href = url; link.download = doc.original_name; link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
