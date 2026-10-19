import { API_BASE_URL, apiRequest } from '@/lib/api';
import type { UserRole } from '@/lib/account-api';

export interface AdminUser {
  id: number;
  display_name: string;
  phone_number: string | null;
  role: UserRole | null;
  role_label: string;
  is_phone_verified: boolean;
  is_active: boolean;
  is_staff: boolean;
  date_joined: string;
}

export interface AdminUsersPage {
  next: string | null;
  previous: string | null;
  results: AdminUser[];
}

export interface AdminUserBusiness {
  id: number;
  kind: 'gallery' | 'agency';
  kind_label: string;
  name: string;
  phone: string;
  province: string;
  city: string;
  address: string;
  description: string;
  established_year: number | null;
  working_hours: string;
  website: string;
  verification_status: string;
  verification_status_label: string;
  national_id: string;
  postal_code: string;
  license_number: string;
  license_issuer: string;
  license_expires_at: string | null;
  company_registration_number: string;
  economic_code: string;
  authorized_representative_name: string;
  import_license_number: string;
  import_license_issuer: string;
  import_license_expires_at: string | null;
  business_card_number: string;
  represented_brands: string[];
}

export interface AdminUserDetail extends AdminUser {
  username: string;
  first_name: string;
  last_name: string;
  email: string;
  last_login: string | null;
  province: string;
  city: string;
  address: string;
  preferred_contact_method: string;
  preferred_contact_method_label: string;
  profile_completed_at: string | null;
  terms_accepted_at: string | null;
  business_name: string;
  business_phone: string;
  business_description: string;
  business_profile: AdminUserBusiness | null;
}

export async function fetchAdminUserDetail(
  id: number,
  signal?: AbortSignal,
): Promise<AdminUserDetail> {
  return apiRequest<AdminUserDetail>(`/auth/admin/users/${id}/`, {
    authenticated: true,
    cache: 'no-store',
    signal,
  });
}

export async function fetchAdminUsers(input: {
  role?: UserRole;
  active?: boolean;
  phone?: string;
  nextUrl?: string;
  signal?: AbortSignal;
} = {}): Promise<AdminUsersPage> {
  let path: string;
  if (input.nextUrl) {
    const apiUrl = new URL(API_BASE_URL);
    const cursorUrl = new URL(input.nextUrl, apiUrl);
    if (
      cursorUrl.origin !== apiUrl.origin ||
      !cursorUrl.pathname.startsWith(`${apiUrl.pathname.replace(/\/$/, '')}/auth/admin/users/`)
    ) {
      throw new Error('نشانی صفحه بعدی نامعتبر است.');
    }
    path = `${cursorUrl.pathname.slice(apiUrl.pathname.replace(/\/$/, '').length)}${cursorUrl.search}`;
  } else {
    const params = new URLSearchParams({ page_size: '20' });
    if (input.role) params.set('role', input.role);
    if (input.active !== undefined) params.set('active', String(input.active));
    if (input.phone?.trim()) params.set('phone', input.phone.trim());
    path = `/auth/admin/users/?${params}`;
  }
  return apiRequest<AdminUsersPage>(path, {
    authenticated: true,
    signal: input.signal,
  });
}
