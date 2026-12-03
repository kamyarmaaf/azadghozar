'use client';

import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { Loader2, X } from 'lucide-react';
import { ApiError } from '@/lib/api';
import { fetchAdminUserDetail, type AdminUser, type AdminUserDetail } from '@/lib/admin-users-api';
import { toPersianNumber } from '@/lib/utils';
import { roleLabels } from '@/stores/auth';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { AdminUserAccessForm } from './AdminUserAccessForm';

type DetailState =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'ready'; user: AdminUserDetail };

function text(value: string | null | undefined): string {
  return value?.trim() || 'ثبت نشده';
}

function date(value: string | null | undefined): string {
  if (!value) return 'ثبت نشده';
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return 'ثبت نشده';
  return new Intl.DateTimeFormat('fa-IR', {
    dateStyle: 'medium',
    ...(value.includes('T') ? { timeStyle: 'short' as const } : {}),
    timeZone: 'Asia/Tehran',
  }).format(parsed);
}

function DetailItem({ label, value, ltr = false, wide = false }: {
  label: string;
  value: ReactNode;
  ltr?: boolean;
  wide?: boolean;
}) {
  return (
    <div className={`min-w-0 space-y-1.5 ${wide ? 'sm:col-span-2' : ''}`}>
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd dir={ltr ? 'ltr' : undefined} className="whitespace-pre-line break-words text-right text-sm leading-7 [overflow-wrap:anywhere]">{value}</dd>
    </div>
  );
}

function DetailSection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="space-y-4 border-b border-border/70 pb-5 last:border-0 last:pb-0">
      <h3 className="text-sm font-semibold text-foreground">{title}</h3>
      <dl className="grid grid-cols-1 gap-x-8 gap-y-4 sm:grid-cols-2">{children}</dl>
    </section>
  );
}

function UserDetails({ user }: { user: AdminUserDetail }) {
  const business = user.business_profile;
  const hasBusiness = business || user.role === 'gallery' || user.role === 'agency'
    || user.business_name || user.business_phone || user.business_description;

  return (
    <div className="space-y-5">
      <DetailSection title="مشخصات فردی">
        <DetailItem label="شناسه کاربر" value={toPersianNumber(user.id)} />
        <DetailItem label="نام کاربری" value={text(user.username)} ltr />
        <DetailItem label="نام" value={text(user.first_name)} />
        <DetailItem label="نام خانوادگی" value={text(user.last_name)} />
        <DetailItem label="شماره موبایل" value={text(user.phone_number)} ltr />
        <DetailItem label="ایمیل" value={text(user.email)} ltr />
      </DetailSection>

      <DetailSection title="اطلاعات حساب">
        <DetailItem label="نقش" value={user.role ? (roleLabels[user.role] || text(user.role_label)) : 'تعیین نشده'} />
        <DetailItem label="وضعیت حساب" value={<Badge variant="outline" className={user.is_active ? 'text-emerald-700' : 'text-red-700'}>{user.is_active ? 'فعال' : 'غیرفعال'}</Badge>} />
        <DetailItem label="تأیید موبایل" value={user.is_phone_verified ? 'تأیید شده' : 'تأیید نشده'} />
        <DetailItem label="دسترسی مدیریت" value={user.is_staff ? 'دارد' : 'ندارد'} />
        <DetailItem label="تاریخ عضویت" value={date(user.date_joined)} />
        <DetailItem label="آخرین ورود" value={user.last_login ? date(user.last_login) : 'ثبت نشده'} />
        <DetailItem label="تکمیل پروفایل" value={user.profile_completed_at ? date(user.profile_completed_at) : 'تکمیل نشده'} />
        <DetailItem label="پذیرش قوانین" value={date(user.terms_accepted_at)} />
      </DetailSection>

      <DetailSection title="اطلاعات تماس و نشانی">
        <DetailItem label="استان" value={text(user.province)} />
        <DetailItem label="شهر" value={text(user.city)} />
        <DetailItem label="روش تماس ترجیحی" value={text(user.preferred_contact_method_label)} wide />
        <DetailItem label="آدرس" value={text(user.address)} wide />
      </DetailSection>

      {hasBusiness && <DetailSection title="اطلاعات کسب‌وکار">
        <DetailItem label="نام کسب‌وکار" value={text(business?.name || user.business_name)} />
        <DetailItem label="تلفن کسب‌وکار" value={text(business?.phone || user.business_phone)} ltr />
        {business && <>
          <DetailItem label="نوع کسب‌وکار" value={text(business.kind_label)} />
          <DetailItem label="وضعیت تأیید کسب‌وکار" value={text(business.verification_status_label)} />
          <DetailItem label="استان کسب‌وکار" value={text(business.province)} />
          <DetailItem label="شهر کسب‌وکار" value={text(business.city)} />
          <DetailItem label="کد پستی" value={text(business.postal_code)} ltr />
          <DetailItem label="شناسه ملی" value={text(business.national_id)} ltr />
          <DetailItem label="سال تأسیس" value={business.established_year ? toPersianNumber(business.established_year) : 'ثبت نشده'} />
          <DetailItem label="وب‌سایت" value={text(business.website)} ltr />
          <DetailItem label="ساعات کاری" value={text(business.working_hours)} wide />
          <DetailItem label="آدرس کسب‌وکار" value={text(business.address)} wide />
        </>}
        <DetailItem label="معرفی کسب‌وکار" value={text(business?.description || user.business_description)} wide />
      </DetailSection>}

      {business && <DetailSection title={business.kind === 'agency' ? 'اطلاعات شرکت و مجوز واردات' : 'اطلاعات پروانه کسب'}>
        {business.kind === 'gallery' ? <>
          <DetailItem label="شماره پروانه کسب" value={text(business.license_number)} ltr />
          <DetailItem label="مرجع صادرکننده پروانه" value={text(business.license_issuer)} />
          <DetailItem label="اعتبار پروانه کسب" value={date(business.license_expires_at)} />
        </> : <>
          <DetailItem label="شماره ثبت شرکت" value={text(business.company_registration_number)} ltr />
          <DetailItem label="کد اقتصادی" value={text(business.economic_code)} ltr />
          <DetailItem label="نماینده قانونی شرکت" value={text(business.authorized_representative_name)} />
          <DetailItem label="شماره مجوز واردات" value={text(business.import_license_number)} ltr />
          <DetailItem label="مرجع صدور مجوز واردات" value={text(business.import_license_issuer)} />
          <DetailItem label="اعتبار مجوز واردات" value={date(business.import_license_expires_at)} />
          <DetailItem label="شماره کارت بازرگانی" value={text(business.business_card_number)} ltr />
          <DetailItem label="برندهای وارداتی" value={business.represented_brands?.length ? business.represented_brands.join('، ') : 'ثبت نشده'} wide />
        </>}
      </DetailSection>}
    </div>
  );
}

export function AdminUserDetailsDialog({ user, returnFocusTo, onClose, onUserChanged }: {
  user: AdminUser;
  returnFocusTo: HTMLElement;
  onClose: () => void;
  onUserChanged?: (user: AdminUser) => void;
}) {
  const [state, setState] = useState<DetailState>({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);
  const [busy, setBusy] = useState(false);
  const syncUser = useCallback((updated: AdminUser) => setState(previous => previous.status === 'ready' ? { status: 'ready', user: { ...previous.user, ...updated } } : previous), []);

  useEffect(() => {
    const controller = new AbortController();
    void fetchAdminUserDetail(user.id, controller.signal).then((details) => {
      if (!controller.signal.aborted) setState({ status: 'ready', user: details });
    }).catch((failure: unknown) => {
      if (controller.signal.aborted) return;
      let message = 'دریافت اطلاعات کاربر انجام نشد. دوباره تلاش کنید.';
      if (failure instanceof ApiError) {
        if (failure.status === 404) message = 'این کاربر پیدا نشد یا از سامانه حذف شده است.';
        if (failure.status === 401) message = 'نشست شما منقضی شده است. دوباره وارد شوید.';
        if (failure.status === 403) message = 'اجازه مشاهده اطلاعات این کاربر را ندارید.';
      }
      setState({ status: 'error', message });
    });
    return () => controller.abort();
  }, [user.id, attempt]);

  return (
    <Dialog open onOpenChange={(open) => { if (!open && !busy) onClose(); }}>
      <DialogContent
        dir="rtl"
        showCloseButton={false}
        className="flex max-h-[85dvh] flex-col gap-0 overflow-hidden rounded-xl p-0 sm:max-w-2xl"
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          if (returnFocusTo.isConnected) returnFocusTo.focus();
        }}
      >
        <DialogHeader className="shrink-0 border-b px-5 py-5 text-right sm:px-6 sm:text-right">
          <div className="flex items-center justify-between gap-4">
            <DialogTitle className="leading-7">اطلاعات کاربر</DialogTitle>
            <DialogClose asChild><Button type="button" disabled={busy} variant="ghost" size="icon" className="size-8 shrink-0" aria-label="بستن اطلاعات کاربر"><X className="size-4" /></Button></DialogClose>
          </div>
          <DialogDescription className="break-words leading-6">{user.display_name} · شناسه {toPersianNumber(user.id)}</DialogDescription>
        </DialogHeader>

        <div className="min-h-0 overflow-y-auto overscroll-contain px-5 py-5 sm:px-6" aria-busy={state.status === 'loading'}>
          {state.status === 'loading' && <div role="status" className="flex min-h-40 items-center justify-center gap-2 text-sm text-muted-foreground"><Loader2 aria-hidden="true" className="size-5 animate-spin" />در حال دریافت اطلاعات کاربر...</div>}
          {state.status === 'error' && <div className="space-y-4 py-6 text-center">
            <p role="alert" className="text-sm leading-7 text-red-700">{state.message}</p>
            <Button type="button" variant="outline" onClick={() => { setState({ status: 'loading' }); setAttempt((value) => value + 1); }}>تلاش مجدد</Button>
          </div>}
          {state.status === 'ready' && <><UserDetails user={state.user} /><AdminUserAccessForm userId={state.user.id} onBusyChange={setBusy} onSynced={syncUser} onSaved={updated => { syncUser(updated); setAttempt(value => value + 1); onUserChanged?.(updated); }} /></>}
        </div>

        <div className="flex shrink-0 justify-end border-t px-5 py-3 sm:px-6">
          <DialogClose asChild><Button type="button" disabled={busy} variant="outline">بستن</Button></DialogClose>
        </div>
      </DialogContent>
    </Dialog>
  );
}
