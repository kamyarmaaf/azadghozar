import { API_BASE_URL, ApiError, apiRequest } from '@/lib/api';
import { withRequestTimeout } from '@/lib/request-timeout';
import type { ReportAttachment } from '@/lib/service-request-api';

export interface GuestServiceReport {
  id: string;
  service_type_label: string;
  vehicle_type: string;
  assigned_expert_name: string;
  expert_note: string;
  admin_note: string;
  completed_at: string | null;
  created_at: string;
  report_attachments: ReportAttachment[];
}
export interface GuestReportGrant { token: string; expiresAt: number; report: GuestServiceReport }
export interface GuestReportChallenge { expires_in: number; resend_in: number }

export function requestGuestReportOtp(requestId: string, phone: string, signal?: AbortSignal) {
  return apiRequest<GuestReportChallenge>('/service-requests/guest-report/request-otp/', {
    method: 'POST', signal, cache: 'no-store',
    body: JSON.stringify({ request_id: requestId, contact_phone: phone }),
  });
}

export async function verifyGuestReportOtp(requestId: string, phone: string, otp: string, signal?: AbortSignal): Promise<GuestReportGrant> {
  const result = await apiRequest<{ report_token: string; expires_in: number; report: GuestServiceReport }>('/service-requests/guest-report/verify/', {
    method: 'POST', signal, cache: 'no-store',
    body: JSON.stringify({ request_id: requestId, contact_phone: phone, otp }),
  });
  if (result.report?.id !== requestId || !result.report_token || !Number.isFinite(result.expires_in) || result.expires_in <= 0) {
    throw new Error('پاسخ دسترسی گزارش معتبر نیست. دوباره تأیید کنید.');
  }
  // This capability stays in component memory; it is never a login session.
  return { token: result.report_token, expiresAt: Date.now() + Math.min(600, result.expires_in) * 1000, report: result.report };
}

export async function downloadGuestReport(requestId: string, token: string, file?: ReportAttachment, signal?: AbortSignal) {
  const path = `/service-requests/guest-report/${encodeURIComponent(requestId)}/${file ? `attachments/${encodeURIComponent(file.id)}/` : 'download/'}`;
  const blob = await withRequestTimeout(async boundedSignal => {
    const response = await fetch(`${API_BASE_URL}${path}`, {
      signal: boundedSignal, cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer',
      headers: { Authorization: `ServiceReport ${token}` },
    });
    if (!response.ok) {
      const payload = await response.json().catch(() => null);
      throw new ApiError(typeof payload?.detail === 'string' ? payload.detail : 'دریافت گزارش انجام نشد. دوباره تلاش کنید.', response.status, payload);
    }
    return response.blob();
  }, 30000, signal);
  if (signal?.aborted) throw new DOMException('Report download cancelled', 'AbortError');
  const url = URL.createObjectURL(blob), link = document.createElement('a');
  link.href = url;
  link.download = (file?.original_name || `service-report-${requestId}.txt`).replace(/[\\/\r\n]/g, '_');
  try {
    link.click();
  } catch (error) {
    URL.revokeObjectURL(url);
    throw error;
  } finally { link.remove(); }
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
