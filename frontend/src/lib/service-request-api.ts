import { API_BASE_URL, apiRequest, getAccessToken, getAuthSessionVersion, getRealtimeAccessToken } from '@/lib/api';
import { withRequestTimeout } from '@/lib/request-timeout';
import type { CursorPage } from '@/lib/business-api';

export const serviceRequestNames = {
  transfer: 'انتقال مالکیت',
  transport: 'حمل و نقل',
  inspection: 'درخواست بازرسی',
  consultation: 'مشاوره تخصصی',
  document_check: 'استعلام مدارک',
  status_check: 'استعلام وضعیت',
  buy_assist: 'همراهی در خرید',
  sell_assist: 'همراهی در فروش',
} as const;

export type ServiceRequestType = keyof typeof serviceRequestNames;

export type ServiceRequestStatus =
  | 'new'
  | 'reviewing'
  | 'assigned'
  | 'in_progress'
  | 'completed'
  | 'cancelled';

export type ServiceRequestPriority = 'normal' | 'high' | 'urgent';

export interface ServiceRequestRecord {
  report_attachments?: ReportAttachment[];
  id: string;
  service_type: ServiceRequestType;
  service_type_label: string;
  contact_name: string;
  contact_phone: string;
  vehicle_type: string;
  details: string;
  listing: number | null;
  listing_title: string;
  requester_name: string;
  assigned_expert: number | null;
  assigned_expert_name: string;
  status: ServiceRequestStatus;
  status_label: string;
  priority: ServiceRequestPriority;
  priority_label: string;
  scheduled_for: string | null;
  admin_note: string;
  expert_note: string;
  completed_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface ExpertOption {
  id: number;
  name: string;
  phone_number: string | null;
}

export type ServiceRequestTrackingResult = Pick<ServiceRequestRecord,
  'id' | 'service_type_label' | 'status' | 'status_label' | 'scheduled_for' | 'admin_note' | 'created_at' | 'updated_at'
> & { report_available: boolean; guest_report_allowed: boolean };

export function trackServiceRequest(trackingCode: string, phone: string, signal?: AbortSignal) {
  return apiRequest<ServiceRequestTrackingResult>('/service-requests/track/', {
    method: 'POST',
    signal,
    cache: 'no-store',
    body: JSON.stringify({ tracking_code: trackingCode, contact_phone: phone }),
  });
}

function servicePagePath(url: string, path: string): string {
  const base = new URL(API_BASE_URL);
  const cursor = new URL(url, base);
  if (cursor.origin !== base.origin || cursor.pathname !== `${base.pathname.replace(/\/$/, '')}${path}`) {
    throw new Error('نشانی صفحهٔ درخواست‌ها معتبر نیست.');
  }
  return `${path}${cursor.search}`;
}

export function createServiceRequest(input: {
  serviceType: ServiceRequestType;
  contactName: string;
  contactPhone: string;
  vehicleType: string;
  details?: string;
  listing?: number;
}): Promise<ServiceRequestRecord> {
  return apiRequest<ServiceRequestRecord>('/service-requests/', {
    method: 'POST',
    authenticated: Boolean(getAccessToken()),
    body: JSON.stringify({
      service_type: input.serviceType,
      contact_name: input.contactName,
      contact_phone: input.contactPhone,
      vehicle_type: input.vehicleType,
      details: input.details || '',
      ...(input.listing ? { listing: input.listing } : {}),
    }),
  });
}

export async function fetchMyServiceRequests(input: {
  serviceType?: ServiceRequestType;
  nextUrl?: string | null;
  signal?: AbortSignal;
} = {}): Promise<CursorPage<ServiceRequestRecord>> {
  if (input.nextUrl) {
    return apiRequest(servicePagePath(input.nextUrl, '/service-requests/mine/'), {
      authenticated: true,
      signal: input.signal,
    });
  }
  const params = new URLSearchParams({ page_size: '20' });
  if (input.serviceType) params.set('service_type', input.serviceType);
  return apiRequest(`/service-requests/mine/?${params.toString()}`, {
    authenticated: true,
    signal: input.signal,
  });
}

export async function fetchAdminServiceRequests(input: {
  status?: ServiceRequestStatus;
  serviceType?: ServiceRequestType;
  query?: string;
  nextUrl?: string | null;
  signal?: AbortSignal;
} = {}): Promise<CursorPage<ServiceRequestRecord>> {
  if (input.nextUrl) {
    return apiRequest(servicePagePath(input.nextUrl, '/service-requests/admin/'), {
      authenticated: true,
      signal: input.signal,
    });
  }
  const params = new URLSearchParams({ page_size: '20' });
  if (input.status) params.set('status', input.status);
  if (input.serviceType) params.set('service_type', input.serviceType);
  if (input.query?.trim()) params.set('q', input.query.trim());
  return apiRequest(`/service-requests/admin/?${params.toString()}`, {
    authenticated: true,
    signal: input.signal,
  });
}

export function updateAdminServiceRequest(
  id: string,
  input: {
    status?: ServiceRequestStatus;
    priority?: ServiceRequestPriority;
    assignedExpert?: number | null;
    adminNote?: string;
    scheduledFor?: string | null;
  },
): Promise<ServiceRequestRecord> {
  return apiRequest(`/service-requests/admin/${encodeURIComponent(id)}/`, {
    method: 'PATCH',
    authenticated: true,
    body: JSON.stringify({
      ...(input.status ? { status: input.status } : {}),
      ...(input.priority ? { priority: input.priority } : {}),
      ...(input.assignedExpert !== undefined
        ? { assigned_expert: input.assignedExpert }
        : {}),
      ...(input.scheduledFor !== undefined ? { scheduled_for: input.scheduledFor } : {}),
      ...(input.adminNote !== undefined ? { admin_note: input.adminNote } : {}),
    }),
  });
}

export async function fetchExpertOptions(nextUrl?: string | null, signal?: AbortSignal): Promise<CursorPage<ExpertOption>> {
  return apiRequest(nextUrl ? servicePagePath(nextUrl, '/service-requests/admin/experts/') : '/service-requests/admin/experts/?page_size=50', {
    authenticated: true,
    signal,
  });
}

export function fetchExpertServiceRequests(input: {
  query?: string;
  status?: ServiceRequestStatus;
  nextUrl?: string | null;
  signal?: AbortSignal;
} = {}): Promise<CursorPage<ServiceRequestRecord>> {
  if (input.nextUrl) {
    return apiRequest(servicePagePath(input.nextUrl, '/service-requests/expert/'), {
      authenticated: true, signal: input.signal,
    });
  }
  const params = new URLSearchParams({ page_size: '20' });
  if (input.status) params.set('status', input.status);
  if (input.query?.trim()) params.set('q', input.query.trim());
  return apiRequest(`/service-requests/expert/?${params.toString()}`, {
    authenticated: true, signal: input.signal,
  });
}

export function updateExpertServiceRequest(
  id: string,
  status: 'in_progress' | 'completed',
  expertNote: string,
  files: File[] = [],
): Promise<ServiceRequestRecord> {
  const body = new FormData();
  body.set('status', status); body.set('expert_note', expertNote);
  files.forEach(file => body.append('files', file));
  return apiRequest(`/service-requests/expert/${encodeURIComponent(id)}/`, {
    method: 'PATCH',
    authenticated: true,
    body: files.length ? body : JSON.stringify({ status, expert_note: expertNote }),
  });
}

export interface ExpertSummary { total: number; assigned: number; in_progress: number; completed: number }
export function fetchExpertSummary(signal?: AbortSignal) {
  return apiRequest<ExpertSummary>('/service-requests/expert/summary/', { authenticated: true, signal, cache: 'no-store' });
}
export interface ReportAttachment { id: string; original_name: string; content_type: string; size: number; created_at: string }
export async function downloadReportAttachment(requestId: string, file: ReportAttachment) {
  const session = getAuthSessionVersion();
  let token = await getRealtimeAccessToken();
  if (!token || session !== getAuthSessionVersion()) throw new Error('دوباره وارد حساب شوید.');
  const send = () => withRequestTimeout(async signal => {
    const response = await fetch(`${API_BASE_URL}/service-requests/${encodeURIComponent(requestId)}/report-attachments/${encodeURIComponent(file.id)}/`, { signal, cache: 'no-store', headers: { Authorization: `Bearer ${token}` } });
    return { response, blob: response.ok ? await response.blob() : null };
  }, 30000);
  let result = await send();
  if (result.response.status === 401) { token = await getRealtimeAccessToken(true); if (!token || session !== getAuthSessionVersion()) throw new Error('نشست شما منقضی شده است.'); result = await send(); }
  if (session !== getAuthSessionVersion()) throw new Error('حساب کاربری تغییر کرده است.');
  if (!result.blob) throw new Error('دریافت پیوست انجام نشد.');
  const url = URL.createObjectURL(result.blob), link = document.createElement('a');
  link.href = url; link.download = file.original_name; link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

