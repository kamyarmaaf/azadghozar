import type { BusinessProfile, BusinessProfileUpdate, BusinessKind } from '@/lib/business-api';
import { normalizeAuthDigits } from '@/lib/auth-input';
type Field = { key: keyof BusinessProfileUpdate; label: string; required?: boolean; max?: number; type?: string };
export const commonBusinessFields: Field[] = [
  { key: 'name', label: 'نام کسب‌وکار', required: true, max: 200 },
  { key: 'phone', label: 'تلفن تماس با کد شهر', required: true, max: 20, type: 'tel' },
  { key: 'province', label: 'استان', required: true, max: 64 },
  { key: 'city', label: 'شهر', required: true, max: 64 },
  { key: 'postal_code', label: 'کد پستی ۱۰ رقمی', required: true, max: 10 },
  { key: 'address', label: 'آدرس کامل', required: true },
  { key: 'description', label: 'معرفی کسب‌وکار' },
  { key: 'website', label: 'وب‌سایت', type: 'url' },
  { key: 'working_hours', label: 'ساعات کاری' },
];
const galleryFields: Field[] = [
  { key: 'license_number', label: 'شماره پروانه کسب', required: true, max: 80 },
  { key: 'license_issuer', label: 'مرجع صادرکننده پروانه کسب', required: true, max: 200 },
  { key: 'license_expires_at', label: 'تاریخ اعتبار پروانه کسب (میلادی)', type: 'date' },
  { key: 'national_id', label: 'شناسه ملی', max: 32 },
];
const agencyFields: Field[] = [
  { key: 'national_id', label: 'شناسه ملی شرکت', required: true, max: 32 },
  { key: 'company_registration_number', label: 'شماره ثبت شرکت', required: true, max: 80 },
  { key: 'authorized_representative_name', label: 'نام نماینده قانونی شرکت', required: true, max: 200 },
  { key: 'import_license_number', label: 'شماره مجوز واردات', required: true, max: 80 },
  { key: 'import_license_issuer', label: 'مرجع صادرکننده مجوز واردات', required: true, max: 200 },
  { key: 'import_license_expires_at', label: 'تاریخ اعتبار مجوز واردات (میلادی)', type: 'date' },
  { key: 'economic_code', label: 'کد اقتصادی', max: 32 },
  { key: 'business_card_number', label: 'شماره کارت بازرگانی', max: 80 },
  { key: 'represented_brands', label: 'برندهای وارداتی (با ویرگول جدا کنید)', required: true },
];
export function businessFields(kind: BusinessKind) { return [...commonBusinessFields, ...(kind === 'agency' ? agencyFields : galleryFields)]; }
export function businessToForm(profile: BusinessProfile): Record<string, string> {
  return Object.fromEntries(businessFields(profile.kind).map(({ key }) => [key,
    Array.isArray(profile[key]) ? (profile[key] as string[]).join('، ') : String(profile[key] ?? '')]));
}
export function businessFormPayload(form: Record<string, string>, kind: BusinessKind, original?: Record<string, string>): BusinessProfileUpdate {
  return Object.fromEntries(businessFields(kind).filter(({ key }) => !original || form[key] !== original[key]).map(({ key, type }) => {
    let value: string | string[] | null = (form[key] ?? '').trim();
    if (key === 'phone' || key === 'postal_code' || key === 'national_id') value = normalizeAuthDigits(value);
    if (key === 'represented_brands') value = Array.from(new Set(value.split(/[,،\n]/).map(part => part.trim()).filter(Boolean)));
    if (type === 'date' && !value) value = null;
    return [key, value];
  }));
}
