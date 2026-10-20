'use client';
import { AnalyticsPanel, NotificationPanel } from '@/components/dashboard/ActivityPanels';

import { useEffect, useState } from 'react';
import { useNavigation } from '@/stores/navigation';
import { useAuth } from '@/stores/auth';
import { cn, toPersianNumber, formatPrice } from '@/lib/utils';
import {
  deleteVehicleListing,
  fetchVehicleListings,
  fetchManagedListingSummary,
  type ManagedListingSummary,
  type ListingQuery,
  type ListingStatus,
  listingImageUrl,
  type VehicleListing,
} from '@/lib/listing-api';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs';
import { Badge } from '@/components/ui/badge';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Table, TableHeader, TableBody, TableHead, TableRow, TableCell } from '@/components/ui/table';
import { Input } from '@/components/ui/input';
import { ApiError } from '@/lib/api';
import {
  Car, Eye, ArrowLeftRight, BarChart3, MessageSquare,
  Settings, Pencil, Trash2, Plus, TrendingUp, DollarSign, UserPlus, Loader2, RefreshCw,
  CalendarDays,
} from 'lucide-react';
import { ReferralTab } from '@/components/dashboard/ReferralTab';
import { ProfileSettingsForm } from '@/components/dashboard/ProfileSettingsForm';
import { OptimizedImage } from '@/components/ui/optimized-image';
import { MyServiceRequestsPanel } from '@/components/services/MyServiceRequestsPanel';
import { ListingConversationsPanel } from '@/components/dashboard/ListingConversationsPanel';
import { VisitRequestsPanel } from '@/components/vehicle/VisitRequestsPanel';

const statusMap: Record<string, { label: string; className: string }> = {
  active: { label: 'فعال', className: 'bg-emerald-100 text-emerald-700 border-emerald-200' },
  pending: { label: 'در انتظار تایید', className: 'bg-amber-100 text-amber-700 border-amber-200' },
  rejected: { label: 'رد شده', className: 'bg-red-100 text-red-700 border-red-200' },
  sold: { label: 'فروخته شده', className: 'bg-blue-100 text-blue-700 border-blue-200' },
  expired: { label: 'منقضی', className: 'bg-red-100 text-red-700 border-red-200' },
};

export function SellerDashboardPage() {
  const navigateTo = useNavigation((state) => state.navigateTo);
  const currentUser = useAuth((state) => state.currentUser);
  const [activeTab, setActiveTab] = useState('listings');
  const [query, setQuery] = useState({ page: 1, q: '', status: '', ordering: 'newest' });
  const [revision, setRevision] = useState(0);
  const [sellerVehicles, setSellerVehicles] = useState<VehicleListing[]>([]);
  const [isLoadingListings, setIsLoadingListings] = useState(true);
  const [listingsError, setListingsError] = useState('');
  const [hasNext, setHasNext] = useState(false);
  const [listingCount, setListingCount] = useState(0);
  const [summary, setSummary] = useState<ManagedListingSummary | null>(null);
  const [summaryError, setSummaryError] = useState('');
  const [deletingId, setDeletingId] = useState<number | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    setSummaryError('');
    void fetchManagedListingSummary(controller.signal).then(data => {
      if (!controller.signal.aborted) setSummary(data);
    }).catch(error => {
      if (!controller.signal.aborted) setSummaryError(error instanceof Error ? error.message : 'دریافت آمار انجام نشد.');
    });
    return () => controller.abort();
  }, [revision]);

  useEffect(() => {
    if (activeTab !== 'listings') return;
    const controller = new AbortController();
    setIsLoadingListings(true);
    setListingsError('');
    const timer = window.setTimeout(() => {
      void fetchVehicleListings({
        mine: true, authenticated: true, pageSize: 20, page: query.page,
        q: query.q, status: (query.status || undefined) as ListingStatus | undefined,
        ordering: query.ordering as ListingQuery['ordering'], signal: controller.signal,
      }).then(response => {
        if (controller.signal.aborted) return;
        setSellerVehicles(response.results);
        setHasNext(Boolean(response.next));
        setListingCount(response.count);
      }).catch(error => {
        if (controller.signal.aborted) return;
        if (error instanceof ApiError && error.status === 404 && query.page > 1) {
          setQuery(current => ({ ...current, page: current.page - 1 }));
        } else {
          setListingsError(error instanceof Error ? error.message : 'دریافت آگهی‌ها انجام نشد.');
        }
      }).finally(() => { if (!controller.signal.aborted) setIsLoadingListings(false); });
    }, query.q ? 300 : 0);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [activeTab, query, revision]);

  const updateFilter = (key: 'q' | 'status' | 'ordering', value: string) => {
    setIsLoadingListings(true);
    setSellerVehicles([]);
    setQuery(current => ({ ...current, [key]: value, page: 1 }));
  };
  const changePage = (page: number) => {
    setIsLoadingListings(true);
    setSellerVehicles([]);
    setQuery(current => ({ ...current, page }));
  };
  const statValue = (value: number | undefined) => value === undefined ? '—' : toPersianNumber(value);

  const handleDelete = async (listing: VehicleListing) => {
    if (!window.confirm(`آگهی «${listing.brand_name} ${listing.model_name}» حذف شود؟`)) return;
    setDeletingId(listing.id);
    try {
      await deleteVehicleListing(listing.id);
      setSellerVehicles([]);
      setIsLoadingListings(true);
      if (sellerVehicles.length === 1 && query.page > 1) {
        setQuery(current => ({ ...current, page: current.page - 1 }));
      }
      setRevision(value => value + 1);
    } catch (error) {
      setListingsError(error instanceof Error ? error.message : 'حذف آگهی انجام نشد.');
    } finally {
      setDeletingId(null);
    }
  };

  const stats = [
    { label: 'کل آگهی‌های فعال', value: statValue(summary?.active), icon: Car, color: 'text-emerald-600 bg-emerald-50' },
    { label: 'کل آگهی‌های در انتظار تأیید', value: statValue(summary?.pending), icon: RefreshCw, color: 'text-amber-600 bg-amber-50' },
    { label: 'بازدید کل آگهی‌ها', value: statValue(summary?.views), icon: Eye, color: 'text-gold-dark bg-gold/10' },
    { label: 'کل آگهی‌های قابل‌مدیریت', value: statValue(summary?.total), icon: ArrowLeftRight, color: 'text-violet-600 bg-violet-50' },
  ];

  const tabs = [
    { value: 'listings', label: 'آگهی‌های من', icon: Car },
    { value: 'visits', label: 'درخواست‌های بازدید', icon: CalendarDays },
    { value: 'inspections', label: 'درخواست‌های بازرسی', icon: BarChart3 },
    { value: 'stats', label: 'آمار محدود', icon: TrendingUp },
    { value: 'messages', label: 'پیام‌ها', icon: MessageSquare },
    { value: 'referral', label: 'دعوت از دوستان', icon: UserPlus },
    { value: 'settings', label: 'تنظیمات', icon: Settings },
  ];

  return (
    <div className="py-8 px-4">
      <div className="max-w-7xl mx-auto">
        {/* Top Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3 mb-8">
          <div className="flex items-center gap-4">
            <Avatar className="size-11">
              {currentUser?.profilePhoto && <AvatarImage src={currentUser.profilePhoto} alt="عکس پروفایل" className="object-cover" />}
              <AvatarFallback className="bg-brand text-white text-sm font-bold">{currentUser?.avatar || 'ک'}</AvatarFallback>
            </Avatar>
            <div>
              <h1 className="text-xl font-bold">پنل کاربری فروشنده</h1>
              <p className="text-sm text-muted-foreground">{currentUser?.name || 'فروشنده آزادگذر'}</p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2"><NotificationPanel />
          <Button onClick={() => navigateTo('sell')} className="gap-2">
            <Plus className="size-4" />
            ثبت آگهی جدید
          </Button></div>
        </div>

        {/* Stats Row */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-8">
          {stats.map((stat) => {
            const Icon = stat.icon;
            return (
              <Card key={stat.label} className="hover-lift shadow-card">
                <CardContent className="p-4 flex items-center gap-4">
                  <div className={cn('w-12 h-12 rounded-xl flex items-center justify-center shrink-0', stat.color)}>
                    <Icon className="size-6" />
                  </div>
                  <div>
                    <p className="text-2xl font-bold">{stat.value}</p>
                    <p className="text-sm text-muted-foreground">{stat.label}</p>
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>

        {/* Tabs */}
        {summaryError && <div role="alert" className="mb-4 flex flex-wrap items-center gap-3 text-sm text-red-700"><span>{summaryError}</span><Button variant="outline" size="sm" onClick={() => setRevision(value => value + 1)}>دریافت دوباره آمار</Button></div>}
        <Tabs dir="rtl" value={activeTab} onValueChange={setActiveTab}>
          <div className="w-full overflow-x-auto scrollbar-hide">
            <TabsList className="flex w-max min-w-full justify-start md:min-w-0">
              {tabs.map((tab) => {
                const Icon = tab.icon;
                return (
                  <TabsTrigger key={tab.value} value={tab.value} className="gap-1.5 whitespace-nowrap">
                    <Icon className="size-4" />
                    <span className="hidden sm:inline">{tab.label}</span>
                    <span className="sm:hidden">{tab.label.replace(/آگهی‌های من/, 'آگهی‌ها').replace(/درخواست‌های بازرسی/, 'بازرسی').replace(/آمار و گزارش/, 'آمار').replace(/پیام‌ها/, 'پیام').replace(/تنظیمات/, 'تنظیمات')}</span>
                  </TabsTrigger>
                );
              })}
            </TabsList>
          </div>

          {/* My Listings Tab */}
          <TabsContent value="listings" className="mt-6">
            <div className="mb-4 flex flex-col gap-3 sm:flex-row">
              <Input aria-label="جستجو در آگهی‌های من" placeholder="جستجوی برند، مدل یا شهر" value={query.q} disabled={deletingId !== null} onChange={event => updateFilter('q', event.target.value)} className="sm:max-w-sm" />
              <select aria-label="وضعیت آگهی" value={query.status} disabled={deletingId !== null} onChange={event => updateFilter('status', event.target.value)} className="h-10 rounded-md border bg-background px-3 text-sm">
                <option value="">همه وضعیت‌ها</option>
                {Object.entries(statusMap).map(([value, item]) => <option key={value} value={value}>{item.label}</option>)}
              </select>
              <select aria-label="مرتب‌سازی آگهی‌ها" value={query.ordering} disabled={deletingId !== null} onChange={event => updateFilter('ordering', event.target.value)} className="h-10 rounded-md border bg-background px-3 text-sm">
                <option value="newest">جدیدترین</option><option value="cheapest">ارزان‌ترین</option><option value="priciest">گران‌ترین</option><option value="lowest-mileage">کمترین کارکرد</option>
              </select>
            </div>
            <Card>
              <CardContent className="p-0">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead className="text-right">تصویر</TableHead>
                      <TableHead className="text-right">عنوان</TableHead>
                      <TableHead className="text-right">قیمت</TableHead>
                      <TableHead className="text-right">وضعیت</TableHead>
                      <TableHead className="text-right">بازدید</TableHead>
                      <TableHead className="text-right">عملیات</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {isLoadingListings && <TableRow><TableCell colSpan={6}><div className="flex items-center justify-center gap-2 py-8 text-muted-foreground"><Loader2 className="size-5 animate-spin" />در حال دریافت آگهی‌ها...</div></TableCell></TableRow>}
                    {!isLoadingListings && !listingsError && sellerVehicles.length === 0 && <TableRow><TableCell colSpan={6}><div className="py-8 text-center text-sm text-muted-foreground">آگهی‌ای مطابق این فیلترها پیدا نشد.</div></TableCell></TableRow>}
                    {!isLoadingListings && !listingsError && sellerVehicles.map((v) => {
                      const status = statusMap[v.status];
                      return (
                        <TableRow key={v.id}>
                          <TableCell>
                            <OptimizedImage src={listingImageUrl(v)} alt={v.brand_name} width={128} height={88} sizes="64px" className="w-16 h-11 rounded-lg object-cover" />
                          </TableCell>
                          <TableCell>
                            <div>
                              <button className="font-medium text-sm line-clamp-1 hover:text-gold-dark" onClick={() => navigateTo('vehicle-details', { vehicleId: v.id })}>{v.brand_name} {v.model_name}</button>
                              <p className="text-xs text-muted-foreground mt-0.5">{toPersianNumber(v.production_year)}</p>
                            </div>
                          </TableCell>
                          <TableCell>
                            <p className="text-sm font-medium whitespace-nowrap">{v.price === null ? 'تماس بگیرید' : formatPrice(v.price)}</p>
                          </TableCell>
                          <TableCell>
                            <Badge variant="outline" className={cn('text-xs', status.className)}>
                              {status.label}
                            </Badge>
                            {v.status === 'rejected' && v.rejection_reason && (
                              <p className="mt-1 max-w-40 text-[11px] leading-5 text-red-600" title={v.rejection_reason}>
                                علت: {v.rejection_reason}
                              </p>
                            )}
                          </TableCell>
                          <TableCell>
                            <span className="text-sm text-muted-foreground flex items-center gap-1">
                              <Eye className="size-3" />{toPersianNumber(v.view_count)}
                            </span>
                          </TableCell>
                          <TableCell>
                            <div className="flex items-center gap-1">
                              <Button
                                variant="ghost"
                                size="icon"
                                className="size-8"
                                aria-label={`ویرایش آگهی ${v.brand_name} ${v.model_name}`}
                                onClick={() => navigateTo('sell', { vehicleId: v.id })}
                              >
                                <Pencil className="size-4" />
                              </Button>
                              <Button variant="ghost" size="icon" className="size-8 text-danger" aria-label={`حذف آگهی ${v.brand_name} ${v.model_name}`} disabled={deletingId !== null} onClick={() => void handleDelete(v)}>
                                {deletingId === v.id ? <Loader2 className="size-4 animate-spin" /> : <Trash2 className="size-4" />}
                              </Button>
                            </div>
                          </TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              </CardContent>
            </Card>
            {listingsError && <div role="alert" className="mt-3 flex items-center justify-between gap-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700"><span>{listingsError}</span><Button size="sm" variant="outline" onClick={() => setRevision(value => value + 1)}>تلاش دوباره</Button></div>}
            <nav aria-label="صفحه‌بندی آگهی‌های من" className="mt-4 flex flex-wrap items-center justify-between gap-3">
              <p className="text-sm text-muted-foreground" aria-live="polite">صفحه {toPersianNumber(query.page)}{!isLoadingListings && !listingsError ? ` · ${toPersianNumber(listingCount)} آگهی` : ''}</p>
              <div className="flex gap-2">
                <Button variant="outline" disabled={isLoadingListings || deletingId !== null || query.page === 1} onClick={() => changePage(query.page - 1)}>قبلی</Button>
                <Button variant="outline" disabled={isLoadingListings || deletingId !== null || !!listingsError || !hasNext} onClick={() => changePage(query.page + 1)}>بعدی</Button>
              </div>
            </nav>
          </TabsContent>

          {/* Inspections Tab */}
          <TabsContent value="visits" className="mt-6">
            <VisitRequestsPanel mode="managed" />
          </TabsContent>

          {/* Inspections Tab */}
          <TabsContent value="inspections" className="mt-6">
            <MyServiceRequestsPanel serviceType="inspection" />
          </TabsContent>

          {/* Stats Tab */}
          <TabsContent value="stats" className="mt-6">
            <AnalyticsPanel />
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <Card className="hover-lift shadow-card">
                <CardContent className="p-5">
                  <div className="flex items-center justify-between mb-3">
                    <p className="text-sm text-muted-foreground">میانگین قیمت کل آگهی‌ها</p>
                    <DollarSign className="size-5 text-emerald-600" />
                  </div>
                  <p className="text-xl font-bold">{summary?.average_price != null ? formatPrice(Math.round(summary.average_price)) : 'بدون داده'}</p>
                  <p className="text-xs text-muted-foreground mt-1">بر اساس همه آگهی‌های قیمت‌دار قابل‌مدیریت</p>
                </CardContent>
              </Card>
              <Card className="hover-lift shadow-card">
                <CardContent className="p-5">
                  <div className="flex items-center justify-between mb-3">
                    <p className="text-sm text-muted-foreground">کل آگهی‌های فعال</p>
                    <Car className="size-5 text-violet-600" />
                  </div>
                  <p className="text-3xl font-bold">{statValue(summary?.active)}</p>
                  <p className="text-xs text-muted-foreground mt-1">از {statValue(summary?.total)} آگهی قابل‌مدیریت</p>
                </CardContent>
              </Card>
            </div>
          </TabsContent>

          {/* Messages Tab */}
          <TabsContent value="messages" className="mt-6">
            <ListingConversationsPanel />
          </TabsContent>

          {/* Referral Tab */}
          <TabsContent value="referral" className="mt-6">
            <ReferralTab />
          </TabsContent>

          {/* Settings Tab */}
          <TabsContent value="settings" className="mt-6">
            <Card>
              <CardHeader>
                <CardTitle className="text-lg">تنظیمات پروفایل فروشنده</CardTitle>
              </CardHeader>
              <CardContent>
                <ProfileSettingsForm />
              </CardContent>
            </Card>
          </TabsContent>
        </Tabs>
      </div>
    </div>
  );
}
