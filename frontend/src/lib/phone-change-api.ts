import { apiRequest, ApiError, getAuthSessionVersion, saveAuthTokens } from '@/lib/api';
import { mapUser, type AuthResponse } from '@/lib/account-api';

export type PhoneChangeStage = 'current' | 'new';
export interface PhoneChange {
  id: string;
  stage: PhoneChangeStage | 'expired' | 'cancelled' | 'complete';
  old_phone: string;
  new_phone: string;
  expires_at: string;
  otp_expires_at: string | null;
  resend_at: string | null;
  authentication?: AuthResponse;
}

export function latinDigits(value: string) {
  return value.replace(/[۰-۹٠-٩]/g, digit => String('۰۱۲۳۴۵۶۷۸۹'.includes(digit) ? '۰۱۲۳۴۵۶۷۸۹'.indexOf(digit) : '٠١٢٣٤٥٦٧٨٩'.indexOf(digit)));
}

export function normalizeNewPhone(value: string) {
  let digits = latinDigits(value).replace(/[\s()+-]/g, '');
  if (digits.startsWith('0098')) digits = digits.slice(4);
  else if (digits.startsWith('98')) digits = digits.slice(2);
  else if (digits.startsWith('0')) digits = digits.slice(1);
  if (!/^9[0-9]{9}$/.test(digits)) throw new Error('شماره موبایل معتبر وارد کنید؛ مثلاً ۰۹۱۲۳۴۵۶۷۸۹.');
  return '+98' + digits;
}

const root = '/auth/phone-change/';
const options = (method: string, signal?: AbortSignal, body?: unknown) => ({ method, signal, authenticated: true, cache: 'no-store' as const, timeoutMs: 30000, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
const path = (id: string) => root + encodeURIComponent(id) + '/';
export const startPhoneChange = (phone: string, signal?: AbortSignal) => apiRequest<PhoneChange>(root, options('POST', signal, { phone_number: normalizeNewPhone(phone) }));
export const readPhoneChange = (id: string, signal?: AbortSignal) => apiRequest<PhoneChange>(path(id), options('GET', signal));
export const cancelPhoneChange = (id: string) => apiRequest<void>(path(id), options('DELETE'));
export const sendPhoneChangeCode = (id: string, stage: PhoneChangeStage, signal?: AbortSignal) => apiRequest<PhoneChange>(path(id) + 'send-otp/', options('POST', signal, { stage }));
export function verifyPhoneChangeCode(id: string, stage: PhoneChangeStage, otp: string, signal?: AbortSignal) {
  const digits = latinDigits(otp).trim();
  if (!/^[0-9]{6}$/.test(digits)) throw new Error('کد تأیید باید ۶ رقم باشد.');
  return apiRequest<PhoneChange>(path(id) + 'verify-otp/', options('POST', signal, { stage, otp: digits }));
}

// Called only after the serialized profile operation completes, since rotating
// this user's session intentionally changes the API session-version guard.
export function acceptPhoneChangeSession(result: PhoneChange, version: string, userId: number) {
  if (version !== getAuthSessionVersion()) throw new ApiError('حساب کاربری تغییر کرده است؛ نتیجه کنار گذاشته شد.', 409, null);
  const auth = result.authentication;
  if (result.stage !== 'complete' || !auth?.access || !auth.refresh || auth.user?.id !== userId || auth.user.phone_number !== result.new_phone) {
    throw new ApiError('نتیجهٔ تغییر شماره قابل تأیید نیست؛ دوباره وارد حساب شوید.', 502, null);
  }
  const user = mapUser(auth.user);
  saveAuthTokens({ access: auth.access, refresh: auth.refresh });
  return user;
}

export function phoneChangeMessage(error: unknown) {
  const message = error instanceof Error ? error.message : 'انجام درخواست ممکن نشد؛ دوباره تلاش کنید.';
  if (message.includes('Maximum verification attempts')) return 'تعداد تلاش‌های کد تمام شده است؛ کد جدید دریافت کنید.';
  if (message.includes('OTP is incorrect')) return 'کد تأیید نادرست است.';
  if (message.includes('OTP is invalid or has expired')) return 'کد منقضی شده یا معتبر نیست؛ کد جدید دریافت کنید.';
  if (message.includes('OTP was recently requested')) return 'برای ارسال دوباره، تا پایان شمارش معکوس صبر کنید.';
  if (message.includes('Too many OTP requests')) return 'تعداد پیامک‌های درخواستی زیاد است؛ یک ساعت بعد تلاش کنید.';
  if (message.includes('Failed to fetch')) return 'ارتباط قطع شد؛ وضعیت درخواست را بررسی یا دوباره تلاش کنید.';
  return message;
}
