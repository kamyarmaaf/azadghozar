'use client';

import { useCallback, useState } from 'react';
import { useCursorPage } from '@/hooks/use-cursor-page';
import { Building2, CheckCircle2, Loader2, XCircle } from 'lucide-react';
import { AdminBusinessDetailsDialog } from './AdminBusinessDetailsDialog';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { Textarea } from '@/components/ui/textarea';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import {
  fetchAdminBusinesses,
  fetchAdminSubscriptions,
  reviewBusiness,
  reviewSubscription,
  type BusinessKind,
  type BusinessProfile,
} from '@/lib/business-api';

const statusLabels: Record<BusinessProfile['verification_status'], string> = {
  pending: 'در انتظار بررسی',
  verified: 'تأییدشده',
  rejected: 'ردشده',
  suspended: 'معلق',
};

export function AdminBusinessPanel({ kind }: { kind: BusinessKind }) {
  const fetchBusinesses = useCallback((url: string | null, signal: AbortSignal) => fetchAdminBusinesses({ kind, nextUrl: url || undefined, signal }), [kind]);
  const fetchSubscriptions = useCallback((url: string | null, signal: AbortSignal) => fetchAdminSubscriptions('pending', url || undefined, signal), []);
  const businessPage = useCursorPage(fetchBusinesses);
  const subscriptionPage = useCursorPage(fetchSubscriptions, kind === 'agency');
  const { items: businesses, setItems: setBusinesses } = businessPage;
  const { items: subscriptions, setItems: setSubscriptions } = subscriptionPage;
  const loading = businessPage.loading || (kind === 'agency' && subscriptionPage.loading);
  const [actionId, setActionId] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [detailId, setDetailId] = useState<number | null>(null);
  const [review, setReview] = useState<{ id: number; action: 'reject' | 'suspend' } | null>(null);
  const [reviewNote, setReviewNote] = useState('');
  const [reviewError, setReviewError] = useState('');
  const openReview = (id: number, action: 'reject' | 'suspend') => {
    setReview({ id, action }); setReviewNote(''); setReviewError('');
  };

  const load = () => { setError(''); businessPage.reload(); if (kind === 'agency') subscriptionPage.reload(); };
  const pageError = error || businessPage.error || subscriptionPage.error;

  const decideBusiness = async (id: number, action: 'verify' | 'reject' | 'suspend') => {
    if (actionId !== null) return;
    const note = action === 'verify' ? '' : reviewNote.trim();
    if (action !== 'verify' && (!note || note.length > 2000)) {
      setReviewError('دلیل رد یا تعلیق را حداکثر در ۲۰۰۰ نویسه وارد کنید.');
      return;
    }
    setActionId(`business-${id}`);
    try {
      const updated = await reviewBusiness(id, action, note);
      setBusinesses((current) => current.map((item) => item.id === id ? updated : item));
      setSubscriptions((current) => current.map((item) => item.business === id ? { ...item, business_verification_status: updated.verification_status } : item));
      setReview(null);
      setError('');
    } catch (requestError) {
      const message = requestError instanceof Error ? requestError.message : 'عملیات انجام نشد.';
      if (action === 'verify') setError(message); else setReviewError(message);
    } finally {
      setActionId(null);
    }
  };

  const decideSubscription = async (id: number, action: 'approve' | 'reject') => {
    if (action === 'approve' && !window.confirm('با تأیید، نقش نمایندگی و اشتراک فعال می‌شود. پرداخت آنلاین هنوز متصل نیست؛ آیا ادامه می‌دهید؟')) return;
    let note = '';
    if (action === 'reject') {
      const answer = window.prompt('دلیل رد درخواست نمایندگی را وارد کنید:');
      if (answer === null) return;
      note = answer.trim();
      if (!note) {
        setError('برای رد درخواست نمایندگی، ثبت دلیل الزامی است.');
        return;
      }
    }
    setActionId(`subscription-${id}`);
    try {
      await reviewSubscription(id, action, note);
      setSubscriptions((current) => current.filter((item) => item.id !== id));
      setError('');
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : 'عملیات انجام نشد.');
    } finally {
      setActionId(null);
    }
  };

  if (loading) return <div className="flex justify-center p-12"><Loader2 className="size-6 animate-spin" /></div>;

  return (
    <div className="space-y-6">
      {detailId !== null && <AdminBusinessDetailsDialog key={detailId} id={detailId} onClose={() => setDetailId(null)} />}
      <Dialog open={review !== null} onOpenChange={(open) => { if (!open && actionId === null) setReview(null); }}>
        <DialogContent dir="rtl">
          <DialogHeader><DialogTitle>{review?.action === 'suspend' ? 'تعلیق کسب‌وکار' : 'رد کسب‌وکار'}</DialogTitle><DialogDescription>دلیل ثبت‌شده در پنل صاحب کسب‌وکار نمایش داده می‌شود.</DialogDescription></DialogHeader>
          <form className="space-y-4" onSubmit={(event) => { event.preventDefault(); if (review) void decideBusiness(review.id, review.action); }}>
            <label htmlFor="business-review-note">دلیل تصمیم</label>
            <Textarea id="business-review-note" required maxLength={2000} rows={4} value={reviewNote} onChange={(event) => setReviewNote(event.target.value)} disabled={actionId !== null} />
            {reviewError && <p role="alert" className="text-sm text-red-700">{reviewError}</p>}
            <div className="flex gap-2"><Button type="submit" disabled={actionId !== null}>{actionId ? 'در حال ثبت...' : 'ثبت تصمیم'}</Button><Button type="button" variant="outline" disabled={actionId !== null} onClick={() => setReview(null)}>انصراف</Button></div>
          </form>
        </DialogContent>
      </Dialog>
      {pageError && <div role="alert" className="flex items-center justify-between gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700"><span>{pageError}</span><Button size="sm" variant="outline" onClick={() => void load()}>بارگیری دوباره</Button></div>}
      {kind === 'agency' && (
        <Card>
          <CardHeader><CardTitle className="text-lg">درخواست‌های ارتقا به نمایندگی</CardTitle></CardHeader>
          <CardContent>
            <p role="status" className="mb-3 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-950">تأیید این درخواست، نقش و اشتراک نمایندگی را بلافاصله فعال می‌کند؛ اتصال پرداخت آنلاین هنوز وجود ندارد.</p>
            {subscriptions.length === 0 && !pageError ? (
              <p className="py-6 text-center text-sm text-muted-foreground">درخواست جدیدی وجود ندارد.</p>
            ) : (
              <div className="divide-y">
                {subscriptions.map((item) => {
                  const businessVerified = item.business_verification_status === 'verified';
                  return (
                    <div key={item.id} className="flex flex-wrap items-center justify-between gap-3 py-4">
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <p className="font-medium">{item.business_name}</p>
                          <Badge variant="outline">
                            احراز کسب‌وکار: {statusLabels[item.business_verification_status]}
                          </Badge>
                        </div>
                        <p className="mt-1 text-sm text-muted-foreground">{item.plan_label}</p>
                        {!businessVerified && (
                          <p className="mt-1 text-xs text-amber-700">ابتدا پروفایل این کسب‌وکار را تأیید کنید.</p>
                        )}
                      </div>
                      <div className="flex gap-2">
                        <Button
                          size="sm"
                          disabled={actionId !== null || !businessVerified}
                          onClick={() => void decideSubscription(item.id, 'approve')}
                        >
                          <CheckCircle2 className="size-4" /> تأیید
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          className="text-red-600"
                          disabled={actionId !== null}
                          onClick={() => void decideSubscription(item.id, 'reject')}
                        >
                          <XCircle className="size-4" /> رد
                        </Button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
            <nav aria-label="صفحه‌بندی درخواست‌های نمایندگی" className="flex flex-wrap justify-center gap-3 border-t pt-4"><Button variant="outline" disabled={!subscriptionPage.previous || loading || actionId !== null} onClick={() => subscriptionPage.changePage(subscriptionPage.previous)}>قبلی</Button><Button variant="outline" disabled={!subscriptionPage.next || loading || actionId !== null} onClick={() => subscriptionPage.changePage(subscriptionPage.next)}>بعدی</Button></nav>
          </CardContent>
        </Card>
      )}
      <Card>
        <CardHeader><CardTitle className="flex items-center gap-2 text-lg"><Building2 className="size-5" /> {kind === 'gallery' ? 'نمایشگاه‌ها' : 'نمایندگی‌ها'}</CardTitle></CardHeader>
        <CardContent>
          {businesses.length === 0 && !pageError ? (
            <p className="py-8 text-center text-sm text-muted-foreground">موردی ثبت نشده است.</p>
          ) : (
            <div className="divide-y">
              {businesses.map((business) => (
                <div key={business.id} className="flex flex-wrap items-center justify-between gap-4 py-4">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="font-medium">{business.name}</p>
                      <Badge variant="outline">{statusLabels[business.verification_status]}</Badge>
                    </div>
                    <p className="mt-1 text-xs text-muted-foreground">
                      {[business.province, business.city, business.phone].filter(Boolean).join(' · ') || 'اطلاعات تماس ثبت نشده'}
                    </p>
                    {business.address && <p className="mt-1 text-xs text-muted-foreground">آدرس: {business.address}</p>}
                    <div className="mt-2 flex flex-wrap gap-2 text-xs">
                      <span className="rounded-md bg-muted px-2 py-1">
                        {business.kind === 'agency' ? 'مجوز واردات' : 'پروانه کسب'}: {(business.kind === 'agency' ? business.import_license_number : business.license_number) || 'ثبت نشده'}
                      </span>
                      <span className="rounded-md bg-muted px-2 py-1">
                        شناسه ملی: {business.national_id || 'ثبت نشده'}
                      </span>
                    </div>
                    {business.verification_note && (
                      <p className="mt-2 text-xs text-red-600">توضیح مدیریت: {business.verification_note}</p>
                    )}
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <Button size="sm" variant="outline" onClick={() => setDetailId(business.id)}>مشاهده</Button>
                    <Button
                      size="sm"
                      disabled={actionId !== null || business.verification_status === 'verified'}
                      onClick={() => void decideBusiness(business.id, 'verify')}
                    >
                      <CheckCircle2 className="size-4" /> تأیید
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      className="text-red-600"
                      disabled={actionId !== null}
                      onClick={() => openReview(
                        business.id,
                        business.verification_status === 'verified' ? 'suspend' : 'reject',
                      )}
                    >
                      <XCircle className="size-4" /> {business.verification_status === 'verified' ? 'تعلیق' : 'رد'}
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          )}
          <nav aria-label="صفحه‌بندی کسب‌وکارها" className="flex flex-wrap justify-center gap-3 border-t pt-4"><Button variant="outline" disabled={!businessPage.previous || loading || actionId !== null} onClick={() => { setDetailId(null); businessPage.changePage(businessPage.previous); }}>قبلی</Button><Button variant="outline" disabled={!businessPage.next || loading || actionId !== null} onClick={() => { setDetailId(null); businessPage.changePage(businessPage.next); }}>بعدی</Button></nav>
        </CardContent>
      </Card>
    </div>
  );
}
