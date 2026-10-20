'use client';
import { AdminBroadcastPanel } from '@/components/dashboard/AdminBroadcastPanel';
import { NotificationPanel } from '@/components/dashboard/ActivityPanels';
import { ContentManagementPanel, SystemSettingsPanel } from '@/components/dashboard/ContentManagementPanel';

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
import { AdminServiceRequestsPanel } from '@/components/services/AdminServiceRequestsPanel';
import { AdminUsersPanel } from '@/components/dashboard/AdminUsersPanel';
import { ComingSoonNotice } from '@/components/ui/coming-soon';
import { useAuth } from '@/stores/auth';
import { useNavigation } from '@/stores/navigation';
import {
  Users, Car, FileText,
  LayoutDashboard, Store, Building2, Settings, ClipboardList,
  CheckCircle, XCircle, Clock, Shield,
  UserCog, ArrowLeftRight, Loader2, ChevronDown, Flame, Sparkles, Bell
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
        <DropdownMenuLabel>تأیید به‌عنوان</DropdownMenuLabel>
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
  const [activeTab, setActiveTab] = useState('dashboard');
  const activeTabRef = useRef('dashboard');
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
  const [listingCursorUrl, setListingCursorUrl] = useState<string | null>(null);
  const [listingNext, setListingNext] = useState<string | null>(null);
  const [listingPrevious, setListingPrevious] = useState<string | null>(null);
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
    if (!['dashboard', 'listings'].includes(activeTabRef.current)) return;
    listingController.current?.abort();
    const controller = new AbortController();
    listingController.current = controller;
    const requestVersion = ++listingRequestVersion.current;
    setListingsLoading(true);
    setPendingListings([]);
    setListingNext(null);
    setListingPrevious(null);
    setListingsError('');
    try {
      const response = await fetchAdminPendingListings({ nextUrl, signal: controller.signal });
      if (controller.signal.aborted || listingRequestVersion.current !== requestVersion) return;
      setPendingListings(response.results);
      setListingNext(response.next);
      setListingPrevious(response.previous);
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
      roleVersion.current++;
    };
  }, [canManage, activeTab, roleCursor, loadPendingRequests]);

  useEffect(() => {
    if (!canManage || !['dashboard', 'listings'].includes(activeTab)) return;
    const timer = window.setTimeout(() => void loadPendingListings(activeTab === 'dashboard' ? null : listingCursorUrl), 0);
    return () => {
      window.clearTimeout(timer);
      listingController.current?.abort();
      listingRequestVersion.current++;
    };
  }, [canManage, activeTab, listingCursorUrl, loadPendingListings]);

  const handleListingApprove = async (
    id: number,
    campaign: ListingCampaign,
  ) => {
    setListingActionId(id);
    try {
      await approveVehicleListing(id, campaign);
      setPendingListings((items) => items.filter((item) => item.id !== id));
      if (pendingListings.length === 1 && (listingNext || listingPrevious)) {
        setListingCursorUrl(listingNext || listingPrevious);
      } else {
        void loadPendingListings(activeTabRef.current === 'dashboard' ? null : listingCursorUrl);
      }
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
      setRejectId(null);
      setPendingListings((items) => items.filter((item) => item.id !== id));
      if (pendingListings.length === 1 && (listingNext || listingPrevious)) {
        setListingCursorUrl(listingNext || listingPrevious);
      } else {
        void loadPendingListings(activeTabRef.current === 'dashboard' ? null : listingCursorUrl);
      }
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


  const tabs = [
    { value: 'dashboard', label: 'داشبورد', icon: LayoutDashboard },
    { value: 'users', label: 'کاربران', icon: Users },
    { value: 'listings', label: 'آگهی‌ها', icon: Car },
    { value: 'dealers', label: 'نمایندگی‌ها', icon: Store },
    { value: 'galleries', label: 'نمایشگاه‌ها', icon: Building2 },
    { value: 'services', label: 'خدمات', icon: ClipboardList },
    { value: 'role-requests', label: 'درخواست نقش', icon: UserCog },
    { value: 'broadcasts', label: 'اعلان همگانی', icon: Bell },
    { value: 'content', label: 'مدیریت محتوا', icon: FileText },
    { value: 'settings', label: 'پروفایل و تنظیمات', icon: Settings },
  ];

  if (!hasHydrated) {
    return <div role="status" className="p-8 text-center text-muted-foreground">در حال بررسی دسترسی مدیر...</div>;
  }
  if (!canManage) {
    return <div role="alert" className="p-8 text-center">این بخش فقط برای حساب مدیر سامانه در دسترس است.</div>;
  }

  return (
    <div className="py-8 px-4">
      <div className="max-w-7xl mx-auto">
        {/* Top Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3 mb-8">
          <div className="flex items-center gap-4">
            <Avatar className="size-11">
              <AvatarFallback className="bg-gradient-brand text-white text-sm font-bold">
                <Shield className="size-5" />
              </AvatarFallback>
            </Avatar>
            <div>
              <h1 className="text-xl font-bold">پنل مدیریت آزاد گذر</h1>
              <p className="text-sm text-muted-foreground">{currentUser?.name || 'مدیر سیستم'}</p>
            </div>
          </div>
          <NotificationPanel />
        </div>
        <p className="mb-6 rounded-lg border bg-muted/30 p-4 text-sm text-muted-foreground">
          صف‌های زیر داده واقعی را نشان می‌دهند. آمار کل کاربران، بازدید و درآمد تا زمان راه‌اندازی گزارش‌گیری قابل اتکا نمایش داده نمی‌شود.
        </p>

        {/* Tabs */}
        <Tabs dir="rtl" value={activeTab} onValueChange={changeTab}>
          <div className="w-full overflow-x-auto scrollbar-hide">
            <TabsList className="flex w-max min-w-full justify-start md:min-w-0">
              {tabs.map((tab) => {
                const Icon = tab.icon;
                return (
                  <TabsTrigger key={tab.value} value={tab.value} aria-label={tab.label} className="gap-1.5 whitespace-nowrap">
                    <Icon className="size-4" />
                    <span className="hidden lg:inline">{tab.label}</span>
                  </TabsTrigger>
                );
              })}
            </TabsList>
          </div>

          {/* Dashboard Tab */}
          <TabsContent value="dashboard" className="mt-6">
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
              {/* Request queues */}
              <Card className="lg:col-span-2">
                <CardHeader>
                  <CardTitle className="text-lg flex items-center gap-2">
                    <Clock className="size-5" />
                    مدیریت کاربران
                  </CardTitle>
                </CardHeader>
                <CardContent>
                  <p className="text-sm text-muted-foreground leading-7">برای جست‌وجوی سریع موبایل، فیلتر نقش و وضعیت، تب «کاربران» را باز کنید. رویداد ساختگی نمایش داده نمی‌شود.</p>
                </CardContent>
              </Card>

              {/* Pending approvals */}
              <div className="flex flex-col gap-6">
                <Card>
                  <CardHeader>
                    <CardTitle className="text-lg flex items-center gap-2">
                      <Clock className="size-5 text-amber-600" />
                      در انتظار تأیید (صفحهٔ جاری)
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="p-0">
                    {listingsLoading && <div className="flex items-center justify-center gap-2 p-6 text-sm text-muted-foreground"><Loader2 className="size-4 animate-spin" />در حال دریافت...</div>}
                    {listingsError && <div role="alert" className="p-6 text-center text-sm text-red-700">دریافت صف آگهی ناموفق بود.</div>}
                    {!listingsLoading && !listingsError && pendingListings.length === 0 && <div className="p-6 text-center text-sm text-muted-foreground">آگهی در انتظار تأیید نیست.</div>}
                    {pendingListings.slice(0, 3).map((v, i) => (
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

              </div>
            </div>
          </TabsContent>

          {/* Users Tab */}
          <TabsContent value="users" className="mt-6">
            <AdminUsersPanel />
          </TabsContent>

          {/* Listings Tab */}
          <TabsContent value="listings" className="mt-6">
            <p role="status" className="mb-4 rounded-lg border bg-muted/30 p-3 text-sm leading-7 text-muted-foreground">آگهی‌ها با cursor در صفحه‌های ۲۰تایی و بدون شمارش کل جدول بارگیری می‌شوند. پس از بررسی جزئیات، از منوی «تأیید» مشخص کنید آگهی عادی، فروش فوری یا فروش ویژه باشد.</p>
            <Card>
              <CardHeader className="flex-row items-center justify-between">
                <CardTitle className="text-lg">آگهی‌های در انتظار تایید</CardTitle>
                <Badge variant="outline" className="bg-amber-100 text-amber-700 border-amber-200">
                  {toPersianNumber(pendingListings.length)} آگهی در صفحهٔ جاری
                </Badge>
              </CardHeader>
              <CardContent className="p-0">
                {listingsError && <div role="alert" className="m-4 flex items-center justify-between gap-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700"><span>{listingsError}</span><div className="flex gap-2"><Button size="sm" variant="outline" onClick={() => void loadPendingListings(listingCursorUrl)}>تلاش دوباره</Button>{listingCursorUrl && <Button size="sm" variant="outline" onClick={() => setListingCursorUrl(null)}>صفحهٔ اول</Button>}</div></div>}
                {listingsLoading && <div className="flex items-center justify-center gap-2 p-8 text-sm text-muted-foreground"><Loader2 className="size-5 animate-spin" />در حال دریافت آگهی‌ها...</div>}
                {!listingsLoading && !listingsError && pendingListings.length === 0 && <div className="p-8 text-center"><CheckCircle className="size-12 text-emerald-500 mx-auto mb-3" /><p className="font-medium">آگهی در انتظار بررسی نیست</p></div>}
                {pendingListings.map((v, i) => (
                  <div key={v.id}>
                    <div className="flex flex-col gap-4 p-4 sm:flex-row sm:items-center">
                      <OptimizedImage src={pendingListingImageUrl(v)} alt={v.brand_name} width={160} height={112} sizes="80px" className="w-20 h-14 rounded-lg object-cover shrink-0" />
                      <div className="flex-1 min-w-0">
                        <p className="font-semibold text-sm">{v.brand_name} {v.model_name} {v.trim_name}</p>
                        <p className="text-xs text-muted-foreground mt-1">
                          {v.owner_name} · {toPersianNumber(v.production_year)} · {v.price === null ? 'تماس بگیرید' : formatPrice(v.price)}
                        </p>
                        <p className="text-xs text-muted-foreground mt-0.5">
                          تاریخ ثبت: {new Intl.DateTimeFormat('fa-IR').format(new Date(v.created_at))}
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        <Button size="sm" variant="outline" onClick={() => navigateTo('vehicle-details', { vehicleId: v.id })}>جزئیات</Button>
                        <ListingApprovalMenu
                          listing={v}
                          disabled={listingActionId !== null}
                          loading={listingActionId === v.id}
                          onApprove={handleListingApprove}
                        />
                        <Button size="sm" variant="outline" className="gap-1 text-danger border-danger/30 hover:bg-danger/10" disabled={listingActionId !== null} onClick={() => openReject(v.id)}>
                          <XCircle className="size-3.5" />
                          رد
                        </Button>
                      </div>
                    </div>
                    {i < pendingListings.length - 1 && <Separator />}
                  </div>
                ))}
                {!listingsLoading && !listingsError && (listingPrevious || listingNext) && (
                  <nav aria-label="صفحه‌بندی صف آگهی" className="flex items-center justify-center gap-3 border-t p-4">
                    <Button variant="outline" disabled={!listingPrevious} onClick={() => setListingCursorUrl(listingPrevious)}>صفحهٔ قبل</Button>
                    <Button variant="outline" onClick={() => setListingCursorUrl(null)} disabled={!listingCursorUrl}>صفحهٔ اول</Button>
                    <Button variant="outline" disabled={!listingNext} onClick={() => setListingCursorUrl(listingNext)}>صفحهٔ بعد</Button>
                  </nav>
                )}
              </CardContent>
            </Card>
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

          <TabsContent value="broadcasts" className="mt-6"><AdminBroadcastPanel /></TabsContent>

          <TabsContent value="content" className="mt-6">
            <ContentManagementPanel />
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
        </Tabs>
      </div>
    </div>
  );
}
