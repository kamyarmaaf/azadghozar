'use client';
import { useDashboardSection } from '@/hooks/use-dashboard-section';
import { AdminMobileMenu } from '@/components/dashboard/AdminMobileMenu';
import { AdminOverview, adminSections } from '@/components/dashboard/AdminOverview';
import { AdminListingsPanel } from '@/components/dashboard/AdminListingsPanel';
import { AdminPlansPanel } from '@/components/dashboard/AdminPlansPanel';
import { AdminPrivacyPanel } from '@/components/dashboard/PrivacyPanel';
import { AdminJobsMonitorPanel } from '@/components/dashboard/AdminJobsMonitorPanel';
import { ReferralTab } from '@/components/dashboard/ReferralTab';
import { AdminGlobalSearch } from '@/components/dashboard/AdminGlobalSearch';
import { BrandLogo } from '@/components/brand/BrandLogo';
import { AdminNewsletterPanel } from '@/components/dashboard/AdminNewsletterPanel';
import { AdminPaymentGatewaysPanel } from '@/components/dashboard/AdminPaymentGatewaysPanel';
import { AdminAuctionsPanel } from '@/components/dashboard/AdminAuctionsPanel';
import { AdminBroadcastPanel } from '@/components/dashboard/AdminBroadcastPanel';
import { AdminSupportPanel } from '@/components/dashboard/AdminSupportPanel';
import { NotificationPanel } from '@/components/dashboard/ActivityPanels';
import { OrganizationCases } from '@/components/dashboard/OrganizationPanel';
import { ContentManagementPanel, SystemSettingsPanel } from '@/components/dashboard/ContentManagementPanel';
import { AdminCatalogPanel } from '@/components/dashboard/AdminCatalogPanel';

import { cn, toPersianNumber, formatPrice } from '@/lib/utils';
import {
  approveVehicleListing,
  fetchAdminPendingListings,
  pendingListingImageUrl,
  rejectVehicleListing,
  type AdminPendingListing,
  type ListingCampaign,
} from '@/lib/listing-api';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { Textarea } from '@/components/ui/textarea';
import { OptimizedImage } from '@/components/ui/optimized-image';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs';
import { Badge } from '@/components/ui/badge';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { ProfileSettingsForm } from '@/components/dashboard/ProfileSettingsForm';
import { Separator } from '@/components/ui/separator';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { useState, useEffect, useCallback, useRef } from 'react';
import {
  fetchPendingRoleChanges,
  reviewRoleChange,
  type RoleChangeRequest,
} from '@/lib/account-api';
import { roleLabels } from '@/stores/auth';
import { AdminBusinessPanel } from '@/components/business/AdminBusinessPanel';
import { AdminBusinessReviewsPanel } from '@/components/business/BusinessReviews';
import { AdminReportsPanel } from '@/components/dashboard/AdminReportsPanel';
import { AdminServiceRequestsPanel } from '@/components/services/AdminServiceRequestsPanel';
import { AdminUsersPanel } from '@/components/dashboard/AdminUsersPanel';
import { ComingSoonNotice } from '@/components/ui/coming-soon';
import { useAuth } from '@/stores/auth';
import { useNavigation } from '@/stores/navigation';
import {
  CheckCircle, XCircle, Clock, Shield, UserCog, ArrowLeftRight, Loader2,
  ChevronDown, Flame, Sparkles, ChevronLeft, ArrowLeft, BellRing
} from 'lucide-react';

function ListingApprovalMenu({
  listing,
  disabled,
  loading,
  compact = false,
  onApprove,
}: {
  listing: AdminPendingListing;
  disabled: boolean;
  loading: boolean;
  compact?: boolean;
  onApprove: (id: number, campaign: ListingCampaign) => Promise<void>;
}) {
  return (
    <DropdownMenu dir="rtl">
      <DropdownMenuTrigger asChild>
        <Button
          variant={compact ? 'ghost' : 'default'}
          size={compact ? 'icon' : 'sm'}
          aria-label={`انتخاب نوع تأیید ${listing.brand_name} ${listing.model_name}`}
          className={compact
            ? 'size-7 text-success'
            : 'gap-1 bg-success text-white hover:bg-success/90'}
          disabled={disabled}
        >
          {loading ? (
            <Loader2 className="size-3.5 animate-spin" />
          ) : (
            <CheckCircle className="size-3.5" />
          )}
          {!compact && (
            <>
              تأیید
              <ChevronDown className="size-3.5" />
            </>
          )}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-48 text-right">
        <DropdownMenuLabel>{listing.requested_instant_sale ? 'درخواست گالری: فروش فوری · تأیید به‌عنوان' : 'تأیید به‌عنوان'}</DropdownMenuLabel>
        <DropdownMenuItem
          className="cursor-pointer justify-start"
          onSelect={() => void onApprove(listing.id, 'regular')}
        >
          <CheckCircle className="size-4 text-success" />
          آگهی عادی
        </DropdownMenuItem>
        <DropdownMenuItem
          className="cursor-pointer justify-start"
          onSelect={() => void onApprove(listing.id, 'instant')}
        >
          <Flame className="size-4 text-destructive" />
          فروش فوری
        </DropdownMenuItem>
        <DropdownMenuItem
          className="cursor-pointer justify-start"
          onSelect={() => void onApprove(listing.id, 'special')}
        >
          <Sparkles className="size-4 text-gold-dark" />
          فروش ویژه
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function AdminDashboardPage() {
  const navigateTo = useNavigation((state) => state.navigateTo);
  const currentUser = useAuth((state) => state.currentUser);
  const hasHydrated = useAuth((state) => state._hasHydrated);
  const canManage = hasHydrated && currentUser?.role === 'admin';
  const [summaryRevision, setSummaryRevision] = useState(0);

  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [activeTab, setActiveTab] = useDashboardSection('admin-dashboard');
  const activeTabRef = useRef(activeTab);
  useEffect(() => { activeTabRef.current = activeTab; }, [activeTab]);
  const roleController = useRef<AbortController | null>(null);
  const roleVersion = useRef(0);
  const listingController = useRef<AbortController | null>(null);
  const changeTab = (value: string) => {

    activeTabRef.current = value;
    setActiveTab(value);
  };
  const [roleRequests, setRoleRequests] = useState<RoleChangeRequest[]>([]);
  const [roleNext, setRoleNext] = useState<string | null>(null);
  const [roleRequestsLoading, setRoleRequestsLoading] = useState(true);
  const [rolePrevious, setRolePrevious] = useState<string | null>(null);
  const [roleCursor, setRoleCursor] = useState<string | null>(null);
  const [actionLoading, setActionLoading] = useState<string | null>(null);
  const [roleRequestError, setRoleRequestError] = useState('');
  const [roleReview, setRoleReview] = useState<{ request: RoleChangeRequest; action: 'approve' | 'reject' } | null>(null);
  const [roleNote, setRoleNote] = useState('');
  const [roleReviewError, setRoleReviewError] = useState('');
  const openRoleReview = (id: string, action: 'approve' | 'reject') => {
    const request = roleRequests.find((item) => item.id === id);
    if (request) { setRoleReview({ request, action }); setRoleNote(''); setRoleReviewError(''); }
  };
  const [pendingListings, setPendingListings] = useState<AdminPendingListing[]>([]);
  const listingRequestVersion = useRef(0);
  const [listingsLoading, setListingsLoading] = useState(true);
  const [listingActionId, setListingActionId] = useState<number | null>(null);
  const [listingsError, setListingsError] = useState('');
  const [rejectId, setRejectId] = useState<number | null>(null);
  const [rejectReason, setRejectReason] = useState('');
  const [rejectError, setRejectError] = useState('');
  const openReject = (id: number) => {
    setRejectId(id);
    setRejectReason('');
    setRejectError('');
  };

  const loadPendingRequests = useCallback(async (url: string | null) => {
    if (activeTabRef.current !== 'role-requests') return;
    roleController.current?.abort();
    const controller = new AbortController();
    roleController.current = controller;
    const version = ++roleVersion.current;
    setRoleRequestsLoading(true);
    setRoleRequestError('');
    try {
      const response = await fetchPendingRoleChanges({ nextUrl: url || undefined, signal: controller.signal });
      if (controller.signal.aborted || roleVersion.current !== version) return;
      setRoleRequests(response.requests);
      setRoleNext(response.next);
      setRolePrevious(response.previous);
      // Concurrent reviews may empty the last page; return to an available page.
      if (url && response.requests.length === 0) setRoleCursor(response.previous || null);
    } catch (error) {
      if (!controller.signal.aborted && roleVersion.current === version) setRoleRequestError(error instanceof Error ? error.message : 'خطا در دریافت درخواست‌ها');
    } finally {
      if (!controller.signal.aborted && roleVersion.current === version) setRoleRequestsLoading(false);
    }
  }, []);

  const changeRolePage = (url: string | null) => {
    if (!url || roleRequestsLoading || actionLoading) return;
    setRoleRequestsLoading(true);
    setRoleReview(null);
    setRoleCursor(url);
  };

  const loadPendingListings = useCallback(async (nextUrl: string | null) => {
    if (activeTabRef.current !== 'dashboard') return;
    listingController.current?.abort();
    const controller = new AbortController();
    listingController.current = controller;
    const requestVersion = ++listingRequestVersion.current;
    setListingsLoading(true);
    setPendingListings([]);
    setListingsError('');
    try {
      const response = await fetchAdminPendingListings({ nextUrl, signal: controller.signal });
      if (controller.signal.aborted || listingRequestVersion.current !== requestVersion) return;
      setPendingListings(response.results);
    } catch (error) {
      if (!controller.signal.aborted && listingRequestVersion.current === requestVersion) setListingsError(error instanceof Error ? error.message : 'خطا در دریافت آگهی‌ها');
    } finally {
      if (!controller.signal.aborted && listingRequestVersion.current === requestVersion) setListingsLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!canManage || activeTab !== 'role-requests') return;
    const timer = window.setTimeout(() => void loadPendingRequests(roleCursor), 0);
    return () => {
      window.clearTimeout(timer);
      roleController.current?.abort();
      roleVersion.current += 1;
    };
  }, [canManage, activeTab, roleCursor, loadPendingRequests]);

  useEffect(() => {
    if (!canManage || activeTab !== 'dashboard') return;
    const timer = window.setTimeout(() => void loadPendingListings(null), 0);
    return () => {
      window.clearTimeout(timer);
      listingController.current?.abort();
      listingRequestVersion.current += 1;
    };
  }, [canManage, activeTab, loadPendingListings]);

  const handleListingApprove = async (
    id: number,
    campaign: ListingCampaign,
  ) => {
    setListingActionId(id);
    try {
      await approveVehicleListing(id, campaign);
      setSummaryRevision((value) => value + 1);
      setPendingListings((items) => items.filter((item) => item.id !== id));
      void loadPendingListings(null);
      setListingsError('');
    } catch (error) {
      setListingsError(error instanceof Error ? error.message : 'تأیید آگهی انجام نشد.');
    } finally {
      setListingActionId(null);
    }
  };

  const handleListingReject = async (id: number) => {
    const reason = rejectReason.trim();
    if (listingActionId !== null) return;
    if (reason.length < 5 || reason.length > 2000) {
      setRejectError('دلیل رد باید بین ۵ تا ۲۰۰۰ نویسه باشد.');
      return;
    }
    setListingActionId(id);
    try {
      await rejectVehicleListing(id, reason);
      setSummaryRevision((value) => value + 1);
      setRejectId(null);
      setPendingListings((items) => items.filter((item) => item.id !== id));
      void loadPendingListings(null);
      setListingsError('');
    } catch (error) {
      setRejectError(error instanceof Error ? error.message : 'رد آگهی انجام نشد.');
    } finally {
      setListingActionId(null);
    }
  };

  const submitRoleReview = async () => {
    if (!roleReview || actionLoading || roleRequestsLoading) return;
    const note = roleNote.trim();
    if (roleReview.action === 'reject' && !note) {
      setRoleReviewError('دلیل رد درخواست را وارد کنید.');
      return;
    }
    setActionLoading(roleReview.request.id);
    try {
      await reviewRoleChange(roleReview.request.id, roleReview.action, note);
      setRoleRequests((current) => current.filter((item) => item.id !== roleReview.request.id));
      setRoleReview(null);
      setRoleRequestError('');
      await loadPendingRequests(roleCursor);
    } catch (error) {
      setRoleReviewError(error instanceof Error ? error.message : 'ثبت نتیجه انجام نشد.');
    } finally { setActionLoading(null); }
  };


  const activeSection = adminSections.find(({ value }) => value === activeTab);

  if (!hasHydrated) {
    return <div role="status" className="p-8 text-center text-muted-foreground">در حال بررسی دسترسی مدیر...</div>;
  }
  if (!canManage) {
    return <div role="alert" className="p-8 text-center">این بخش فقط برای حساب مدیر سامانه در دسترس است.</div>;
  }

  return (
    <Tabs dir="rtl" orientation="vertical" value={activeTab} onValueChange={changeTab}
      className="min-h-screen gap-0 bg-[#f7f4ef] text-[#25211e] lg:flex-row">
      <aside className={cn('sticky top-0 hidden h-dvh shrink-0 flex-col bg-[#302218] text-white motion-safe:transition-[width] lg:flex',
        sidebarCollapsed ? 'w-[84px]' : 'w-[264px]')}>
        <button type="button" onClick={() => navigateTo('home')} aria-label="صفحه اصلی آزادگذر"
          className="flex h-20 shrink-0 items-center gap-3 border-b border-white/10 px-4">
          <span className="rounded-lg bg-white p-1.5"><BrandLogo className={sidebarCollapsed ? 'w-10' : 'w-16'} /></span>
          {!sidebarCollapsed && <span className="whitespace-nowrap font-black">مدیریت آزادگذر</span>}
        </button>
        <TabsList aria-label="منوی مدیریت" className="flex h-auto w-full flex-1 flex-col items-stretch justify-start gap-1 overflow-y-auto rounded-none bg-transparent p-3">
          {adminSections.map(({ value, label, icon: Icon, upcoming }) => (
            <TabsTrigger key={value} value={value} title={sidebarCollapsed ? label + (upcoming ? ' · به‌زودی' : '') : undefined} aria-label={label}
              className={cn('h-auto min-h-11 flex-none justify-start gap-3 rounded-xl border border-transparent px-3 text-white/80 hover:bg-white/10 data-[state=active]:border-[#b58a50]/60 data-[state=active]:bg-[#f7f4ef] data-[state=active]:font-bold data-[state=active]:text-[#302218]',
                sidebarCollapsed && 'justify-center')}>
              <Icon className="size-[18px] shrink-0" />
              {!sidebarCollapsed && <>
                <span className="flex-1 text-start">{label}</span>
                {upcoming && <span className="rounded-full bg-[#b58a50]/20 px-1.5 py-0.5 text-[10px]">به‌زودی</span>}
              </>}
            </TabsTrigger>
          ))}
        </TabsList>
        <div className="border-t border-white/10 p-3">
          <button type="button" onClick={() => setSidebarCollapsed((value) => !value)}
            aria-label={sidebarCollapsed ? 'باز کردن نوار کناری' : 'جمع کردن نوار کناری'}
            aria-expanded={!sidebarCollapsed}
            className="flex w-full items-center justify-center rounded-xl border border-white/15 p-2 hover:bg-white/10">
            <ChevronLeft className={cn('size-5', !sidebarCollapsed && 'rotate-180')} />
          </button>
        </div>
      </aside>
      <div className="min-w-0 flex-1">
        <header className="sticky top-0 z-30 border-b border-[#302218]/10 bg-[#fffefc]/95 backdrop-blur">
          <div className="flex min-h-20 flex-wrap items-center gap-2 px-4 py-3 sm:gap-3 sm:px-6 lg:px-8">
            <AdminMobileMenu activeSection={activeTab} onSelect={changeTab} onHome={() => navigateTo('home')} />
            <AdminGlobalSearch onSection={changeTab} />
            <div className="ms-auto flex items-center gap-2 sm:gap-3">
              <time className="hidden text-xs text-[#786f68] xl:block" dateTime={new Date().toISOString()}>
                {new Intl.DateTimeFormat('fa-IR', { dateStyle: 'long', timeZone: 'Asia/Tehran' }).format(new Date())}
              </time>
              <NotificationPanel />
              <Button variant="outline" size="sm" aria-label="هشدار خودرو" onClick={() => navigateTo('listing-alerts')}><BellRing className="size-4" /><span className="hidden sm:inline">هشدار خودرو</span></Button>
              <div className="hidden items-center gap-2 border-s border-[#302218]/10 ps-3 md:flex">
                <Avatar className="size-9"><AvatarFallback className="bg-[#302218] text-white"><Shield className="size-4" /></AvatarFallback></Avatar>
                <div><p className="max-w-32 truncate text-sm font-bold">{currentUser?.name || 'مدیر سیستم'}</p><p className="text-xs text-[#786f68]">مدیر سامانه</p></div>
              </div>
              <Button variant="ghost" size="icon" aria-label="صفحه اصلی" onClick={() => navigateTo('home')}><ArrowLeft className="size-4" /></Button>
            </div>
          </div>
        </header>
        <div className="mx-auto max-w-[1500px] px-4 py-5 sm:px-6 lg:p-8">
          <p className="text-sm text-[#786f68]">مرکز کنترل آزادگذر</p>
          <h1 className="mt-1 text-2xl font-black text-[#302218] sm:text-3xl">{activeSection?.label}</h1>
          {activeSection?.upcoming && <TabsContent value={activeSection.value} className="mt-6">
            <ComingSoonNotice title={activeSection.label} detail={activeSection.upcoming} />
          </TabsContent>}

          {/* Dashboard Tab */}
          <TabsContent value="dashboard" className="mt-6">
            <AdminOverview onSelect={changeTab} revision={summaryRevision}>
              <Card className="min-w-0 gap-3 border-[#302218]/10 bg-[#fffefc]">
                <CardHeader className="flex flex-wrap items-center justify-between gap-2">
                  <CardTitle className="flex items-center gap-2"><Clock className="size-4 text-[#9c6f37]" />نیازمند تصمیم</CardTitle>
                  <Button variant="link" size="sm" onClick={() => changeTab('listings')}>مشاهده همه</Button>
                </CardHeader>
                <CardContent className="px-3">
                  {listingsLoading && <div className="flex items-center justify-center gap-2 p-6 text-sm text-muted-foreground"><Loader2 className="size-4 animate-spin" />در حال دریافت...</div>}
                  {listingsError && <div role="alert" className="p-6 text-center text-sm text-red-700">{listingsError} <Button size="sm" variant="outline" onClick={() => void loadPendingListings(null)}>تلاش دوباره</Button></div>}
                  {!listingsLoading && !listingsError && pendingListings.length === 0 && <div className="p-6 text-center text-sm text-muted-foreground">آگهی در انتظار تأیید نیست.</div>}
                  {!listingsLoading && pendingListings.slice(0, 3).map((v, i) => (
                    <div key={v.id}>
                      <div className="flex items-center gap-3 p-3">
                        <OptimizedImage src={pendingListingImageUrl(v)} alt={v.brand_name} width={96} height={72} sizes="48px" className="w-12 h-9 rounded-lg object-cover shrink-0" />
                        <div className="flex-1 min-w-0">
                          <p className="text-sm font-medium line-clamp-1">{v.brand_name} {v.model_name}</p>
                          <p className="text-xs text-muted-foreground">{v.owner_name}</p>
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          <ListingApprovalMenu
                            listing={v}
                            compact
                            disabled={listingActionId !== null}
                            loading={listingActionId === v.id}
                            onApprove={handleListingApprove}
                          />
                          <Button variant="ghost" size="icon" aria-label={`رد ${v.brand_name} ${v.model_name}`} className="size-7 text-danger" disabled={listingActionId !== null} onClick={() => openReject(v.id)}>
                            <XCircle className="size-4" />
                          </Button>
                        </div>
                      </div>
                      {i < Math.min(pendingListings.length, 3) - 1 && <Separator />}
                    </div>
                  ))}
                </CardContent>
              </Card>
            </AdminOverview>
          </TabsContent>

          {/* Users Tab */}
          <TabsContent value="users" className="mt-6">
            <AdminUsersPanel onChanged={() => setSummaryRevision(value => value + 1)} />
          </TabsContent>

          {/* Listings Tab */}
          <TabsContent value="listings" className="mt-6">
            <AdminListingsPanel key={currentUser?.id} onChanged={() => setSummaryRevision(value => value + 1)} />
          </TabsContent>

          <Dialog open={rejectId !== null} onOpenChange={(open) => { if (!open && listingActionId === null) setRejectId(null); }}>
            <DialogContent dir="rtl">
              <DialogHeader>
                <DialogTitle>رد آگهی شماره {rejectId === null ? '' : toPersianNumber(rejectId)}</DialogTitle>
                <DialogDescription>دلیل رد در پنل صاحب آگهی نمایش داده می‌شود تا بتواند آن را اصلاح کند.</DialogDescription>
              </DialogHeader>
              <form className="space-y-4" onSubmit={(event) => { event.preventDefault(); if (rejectId !== null) void handleListingReject(rejectId); }}>
                <label htmlFor="listing-rejection-reason" className="text-sm font-medium">دلیل رد آگهی</label>
                <Textarea id="listing-rejection-reason" value={rejectReason} onChange={(event) => setRejectReason(event.target.value)} minLength={5} maxLength={2000} required disabled={listingActionId !== null} rows={4} />
                {rejectError && <p role="alert" className="text-sm text-red-700">{rejectError}</p>}
                <div className="flex gap-2">
                  <Button type="submit" disabled={listingActionId !== null}> {listingActionId !== null ? 'در حال ثبت...' : 'ثبت دلیل و رد آگهی'}</Button>
                  <Button type="button" variant="outline" disabled={listingActionId !== null} onClick={() => setRejectId(null)}>انصراف</Button>
                </div>
              </form>
            </DialogContent>
          </Dialog>

          <Dialog open={roleReview !== null} onOpenChange={(open) => { if (!open && !actionLoading) setRoleReview(null); }}>
            <DialogContent dir="rtl" className="max-h-[85dvh] overflow-y-auto">
              <DialogHeader><DialogTitle>{roleReview?.action === 'approve' ? 'تأیید تغییر نقش' : 'رد تغییر نقش'}</DialogTitle><DialogDescription>نتیجه و توضیح شما در سوابق درخواست کاربر نمایش داده می‌شود.</DialogDescription></DialogHeader>
              {roleReview && <form className="space-y-4" onSubmit={(event) => { event.preventDefault(); void submitRoleReview(); }}>
                <p>{roleReview.request.userName} · <span dir="ltr">{roleReview.request.userPhone}</span></p>
                <p>از {roleLabels[roleReview.request.fromRole]} به {roleLabels[roleReview.request.toRole]}</p>
                <p className="whitespace-pre-wrap break-words text-sm">دلیل درخواست: {roleReview.request.reason}</p>
                <label htmlFor="role-review-note">{roleReview.action === 'reject' ? 'دلیل رد (الزامی)' : 'توضیح مدیر (اختیاری)'}</label>
                <Textarea id="role-review-note" required={roleReview.action === 'reject'} maxLength={2000} value={roleNote} onChange={(event) => setRoleNote(event.target.value)} disabled={actionLoading !== null} />
                {roleReviewError && <p role="alert" className="text-sm text-red-700">{roleReviewError}</p>}
                <div className="flex gap-2"><Button type="submit" disabled={actionLoading !== null}>{actionLoading ? 'در حال ثبت...' : 'ثبت تصمیم'}</Button><Button type="button" variant="outline" disabled={actionLoading !== null} onClick={() => setRoleReview(null)}>انصراف</Button></div>
              </form>}
            </DialogContent>
          </Dialog>

          {/* Role Change Requests Tab */}
          <TabsContent value="role-requests" className="mt-6">
            <Card>
              <CardHeader className="flex-row items-center justify-between">
                <CardTitle className="text-lg flex items-center gap-2">
                  <UserCog className="size-5" />
                  درخواست‌های تغییر نقش
                </CardTitle>
                <Badge variant="outline" className="bg-amber-100 text-amber-700 border-amber-200">
                  {toPersianNumber(roleRequests.length)} درخواست در صفحه جاری
                </Badge>
              </CardHeader>
              <CardContent className="p-0">
                {roleRequestError && (
                  <div role="alert" className="m-4 flex items-center justify-between gap-3 text-sm text-red-600 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
                    <span>{roleRequestError}</span>
                    <Button size="sm" variant="outline" disabled={roleRequestsLoading} onClick={() => void loadPendingRequests(roleCursor)}>تلاش دوباره</Button>
                  </div>
                )}
                {roleRequestsLoading && <div role="status" className="flex items-center gap-2 p-6 text-sm text-muted-foreground"><Loader2 className="size-4 animate-spin" />در حال دریافت درخواست‌ها...</div>}
                {!roleRequestsLoading && !roleRequestError && roleRequests.length === 0 ? (
                  <div className="p-8 text-center">
                    <CheckCircle className="size-12 text-emerald-500 mx-auto mb-3" />
                    <p className="font-medium">درخواستی در انتظار بررسی نیست</p>
                    <p className="text-sm text-muted-foreground mt-1">همه درخواست‌های تغییر نقش بررسی شده‌اند.</p>
                  </div>
                ) : (
                  roleRequests.map((req, i) => (
                    <div key={req.id}>
                      <div className="p-4">
                        <div className="flex items-start justify-between gap-4">
                          <div className="flex-1 min-w-0">
                            <div className="flex items-center gap-3 mb-2">
                              <Avatar className="size-9">
                                <AvatarFallback className="bg-muted text-xs">{req.userName.charAt(0)}</AvatarFallback>
                              </Avatar>
                              <div>
                                <p className="font-semibold text-sm">{req.userName}</p>
                                <p className="text-xs text-muted-foreground">{req.createdAt}</p>
                              </div>
                            </div>
                            <div className="flex items-center gap-2 mb-2">
                              <Badge variant="secondary" className="text-xs">{roleLabels[req.fromRole]}</Badge>
                              <ArrowLeftRight className="size-3.5 text-muted-foreground" />
                              <Badge variant="outline" className={cn(
                                'text-xs',
                                req.toRole === 'seller' && 'bg-emerald-100 text-emerald-700 border-emerald-200',
                                req.toRole === 'gallery' && 'bg-purple-100 text-purple-700 border-purple-200'
                              )}>
                                {roleLabels[req.toRole]}
                              </Badge>
                              <Badge variant="outline" className="bg-amber-100 text-amber-700 border-amber-200 text-xs">
                                <Clock className="size-3 ml-1" />
                                در انتظار
                              </Badge>
                            </div>
                            <p className="text-sm text-muted-foreground leading-6">{req.reason}</p>
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            <Button
                              size="sm"
                              className="gap-1 bg-success hover:bg-success/90 text-white"
                              onClick={() => openRoleReview(req.id, 'approve')}
                              disabled={actionLoading !== null || roleRequestsLoading}
                            >
                              {actionLoading === req.id ? <Loader2 className="size-3.5 animate-spin" /> : <CheckCircle className="size-3.5" />}
                              تایید
                            </Button>
                            <Button
                              size="sm"
                              variant="outline"
                              className="gap-1 text-danger border-danger/30 hover:bg-danger/10"
                              onClick={() => openRoleReview(req.id, 'reject')}
                              disabled={actionLoading !== null || roleRequestsLoading}
                            >
                              {actionLoading === req.id ? <Loader2 className="size-3.5 animate-spin" /> : <XCircle className="size-3.5" />}
                              رد
                            </Button>
                          </div>
                        </div>
                      </div>
                      {i < roleRequests.length - 1 && <Separator />}
                    </div>
                  ))
                )}
                <nav aria-label="صفحه‌بندی درخواست‌های نقش" className="flex flex-wrap justify-center gap-3 border-t p-4"><Button variant="outline" disabled={!rolePrevious || roleRequestsLoading || actionLoading !== null} onClick={() => changeRolePage(rolePrevious)}>قبلی</Button><Button variant="outline" disabled={!roleNext || roleRequestsLoading || actionLoading !== null} onClick={() => changeRolePage(roleNext)}>بعدی</Button></nav>
              </CardContent>
            </Card>
          </TabsContent>

          <TabsContent value="dealers" className="mt-6">
            <AdminBusinessPanel kind="agency" />
          </TabsContent>

          <TabsContent value="galleries" className="mt-6">
            <AdminBusinessPanel kind="gallery" />
          </TabsContent>

          <TabsContent value="services" className="mt-6">
            <AdminServiceRequestsPanel />
          </TabsContent>

          <TabsContent value="transfers" className="mt-6">
            <AdminServiceRequestsPanel initialType="transfer" initialStatus="" />
          </TabsContent>
          <TabsContent value="inspections" className="mt-6">
            <AdminServiceRequestsPanel initialType="inspection" initialStatus="" />
          </TabsContent>
          <TabsContent value="magazine" className="mt-6">
            <ContentManagementPanel resource="articles" />
          </TabsContent>
          <TabsContent value="catalog" className="mt-6">{activeTab === 'catalog' && <AdminCatalogPanel />}</TabsContent>

          <TabsContent value="newsletter" className="mt-6"><AdminNewsletterPanel /></TabsContent>
          <TabsContent value="payment-gateways" className="mt-6"><AdminPaymentGatewaysPanel /></TabsContent>
          <TabsContent value="auctions" className="mt-6"><AdminAuctionsPanel key={currentUser?.id} /></TabsContent>
          <TabsContent value="reviews" className="mt-6"><AdminBusinessReviewsPanel /></TabsContent>
          <TabsContent value="plans" className="mt-6"><AdminPlansPanel /></TabsContent>
          <TabsContent value="privacy-requests" className="mt-6">{activeTab === 'privacy-requests' && <AdminPrivacyPanel />}</TabsContent>
          <TabsContent value="referral" className="mt-6"><ReferralTab /></TabsContent>
          <TabsContent value="reports" className="mt-6"><AdminReportsPanel /></TabsContent>
          <TabsContent value="jobs" className="mt-6">{activeTab === 'jobs' && <AdminJobsMonitorPanel />}</TabsContent>
          <TabsContent value="complaints" className="mt-6"><OrganizationCases reviewer /></TabsContent>
          <TabsContent value="support" className="mt-6"><AdminSupportPanel /></TabsContent>
          <TabsContent value="broadcasts" className="mt-6"><AdminBroadcastPanel /></TabsContent>

          <TabsContent value="content" className="mt-6">
            <ContentManagementPanel />
          </TabsContent>
          <TabsContent value="homepage-slides" className="mt-6">
            <ContentManagementPanel resource="banners" />
          </TabsContent>

          {/* Admin Settings Tab */}
          <TabsContent value="settings" className="mt-6">
            <Card className="mb-6">
              <CardHeader><CardTitle className="text-lg">پروفایل شخصی مدیر</CardTitle></CardHeader>
              <CardContent><ProfileSettingsForm /></CardContent>
            </Card>
            <Card>
              <CardHeader>
                <CardTitle className="text-lg">تنظیمات سیستم</CardTitle>
              </CardHeader>
              <CardContent>
                <SystemSettingsPanel />
              </CardContent>
            </Card>
          </TabsContent>
        </div>
      </div>
    </Tabs>
  );
}
