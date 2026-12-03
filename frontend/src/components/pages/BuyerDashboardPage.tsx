'use client';
import { useDashboardSection } from '@/hooks/use-dashboard-section';
import { vehicleSpecLabel } from '@/lib/listing-api';
import { NotificationList, useNotificationCount, ViewingHistoryPanel } from '@/components/dashboard/ActivityPanels';
import { fetchListingConversations, type ListingConversation } from '@/lib/listing-messages-api';
import { OrganizationCases } from '@/components/dashboard/OrganizationPanel';

import { useEffect, useState } from 'react';
import { useNavigation } from '@/stores/navigation';
import { useAuth } from '@/stores/auth';
import { useComparison } from '@/stores/comparison';
import { useFavorites } from '@/stores/favorites';
import { useFavoritePage } from '@/hooks/use-favorite-page';
import { useComparisonListings } from '@/hooks/use-comparison-listings';
import { FavoritesPager } from '@/components/vehicle/FavoritesPager';
import { toPersianNumber, formatPrice, formatMileage } from '@/lib/utils';
import {
  comparisonImageUrl,
  listingImageUrl,
} from '@/lib/listing-api';
import { toast } from '@/hooks/use-toast';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { TabsContent } from '@/components/ui/tabs';
import { RoleDashboard } from '@/components/dashboard/RoleDashboard';
import { MyAuctionsPanel } from '@/components/dashboard/MyAuctionsPanel';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { Separator } from '@/components/ui/separator';
import {
  Heart, GitCompare, History, FileText, MessageSquare,
  Settings, Eye, MapPin, UserPlus, UserCog, Loader2, LayoutDashboard, Gavel, Search, Bell, ChevronLeft
} from 'lucide-react';
import { ReferralTab } from '@/components/dashboard/ReferralTab';
import { RoleChangeTab } from '@/components/dashboard/RoleChangeTab';
import { ProfileSettingsForm } from '@/components/dashboard/ProfileSettingsForm';
import { OptimizedImage } from '@/components/ui/optimized-image';
import { MyServiceRequestsPanel } from '@/components/services/MyServiceRequestsPanel';
import { ListingConversationsPanel } from '@/components/dashboard/ListingConversationsPanel';
import { VisitRequestsPanel } from '@/components/vehicle/VisitRequestsPanel';

const primaryTabs = ['dashboard', 'saved', 'auctions', 'messages', 'notifications', 'settings'];
const mobileTabs = primaryTabs.filter(tab => tab !== 'messages');
const overviewCard = 'min-w-0 gap-0 overflow-hidden rounded-2xl border-[#e6e0d8] py-0 shadow-sm';
const overviewCardHeader = 'flex flex-col items-start gap-2 border-b border-[#e6e0d8] px-4 py-4 sm:px-5';

function RecentBuyerMessages({ onOpen, onViewAll }: {
  onOpen: (conversation: ListingConversation) => void;
  onViewAll: () => void;
}) {
  const [items, setItems] = useState<ListingConversation[]>([]);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    void fetchListingConversations(1, controller.signal, 3).then(({ results }) => {
      if (controller.signal.aborted) return;
      setItems(results);
      setStatus('ready');
    }).catch(() => {
      if (!controller.signal.aborted) setStatus('error');
    });
    return () => controller.abort();
  }, [retry]);

  return <Card className={overviewCard}>
    <CardHeader className={overviewCardHeader}>
      <CardTitle className="text-base">پیام‌های اخیر</CardTitle>
      <Button variant="ghost" size="sm" className="shrink-0 text-xs" onClick={onViewAll}>مشاهده همه <ChevronLeft className="size-3.5" /></Button>
    </CardHeader>
    <CardContent className="divide-y p-0">
      {status === 'loading' && <p className="p-4 text-sm text-muted-foreground" role="status">در حال دریافت پیام‌ها…</p>}
      {status === 'error' && <div className="p-4"><p role="alert" className="text-sm">دریافت پیام‌ها انجام نشد.</p><Button variant="outline" size="sm" className="mt-2" onClick={() => {
        setStatus('loading');
        setRetry(value => value + 1);
      }}>تلاش دوباره</Button></div>}
      {status === 'ready' && !items.length && <p className="p-4 text-sm text-muted-foreground">هنوز گفت‌وگویی ندارید.</p>}
      {items.map(item => <button key={item.id} type="button" onClick={() => onOpen(item)} className="flex w-full items-center gap-3 px-4 py-3 text-right hover:bg-muted/40 sm:px-5">
        <Avatar className="size-10 shrink-0"><AvatarFallback className="bg-[#2c526d] text-white">{item.other_party_name.charAt(0) || 'آ'}</AvatarFallback></Avatar>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-semibold">{item.other_party_name || item.listing_title}</span>
          <span className="mt-1 block truncate text-xs text-muted-foreground">{item.last_message_text || item.listing_title}</span>
        </span>
        {item.unread_count > 0 && <span aria-label="پیام خوانده‌نشده" className="shrink-0 rounded-full bg-gold px-1.5 text-xs text-brand">{toPersianNumber(item.unread_count)}</span>}
      </button>)}
    </CardContent>
  </Card>;
}

export function BuyerDashboardPage() {
  const navigateTo = useNavigation((s) => s.navigateTo);
  const currentUser = useAuth((state) => state.currentUser);
  const isAuthenticated = useAuth((state) => state.isAuthenticated);
  const mutatingFavoriteIds = useFavorites((state) => state.mutatingIds);
  const comparisonIds = useComparison((state) => state.selectedIds);
  const [activeTab, setActiveTab] = useDashboardSection('buyer-dashboard');
  const { listings: favoriteListings, data: favoriteData, page: favoritePage, setPage: setFavoritePage,
    loading: favoritesLoading, error: favoritesError, reload: reloadFavorites, removeFavorite } = useFavoritePage(
    isAuthenticated && ['dashboard', 'saved'].includes(activeTab), activeTab === 'dashboard' ? 3 : 12,
  );
  const favoritesLoaded = !!favoriteData;
  const [initialConversation, setInitialConversation] = useState<ListingConversation>();
  const unreadCount = useNotificationCount();
  const unreadLabel = unreadCount === null ? '' : `${toPersianNumber(unreadCount)} خوانده‌نشده`;

  function selectTab(tab: string) {
    setInitialConversation(undefined);
    setActiveTab(tab);
  }
  const { listings: comparisonListings, loading: comparisonLoading, error: comparisonError,
    reload: reloadComparison } = useComparisonListings(comparisonIds, activeTab === 'compare');

  const handleRemoveFavorite = async (listingId: number) => {
    try {
      await removeFavorite(listingId);
      toast({ title: 'آگهی از علاقه‌مندی‌ها حذف شد' });
    } catch (error) {
      toast({
        title: 'حذف آگهی انجام نشد',
        description: error instanceof Error ? error.message : 'دوباره تلاش کنید.',
        variant: 'destructive',
      });
    }
  };

  const tabs = [
    { value: 'dashboard', label: 'داشبورد', icon: LayoutDashboard },
    { value: 'auctions', label: 'مزایده‌های من', icon: Gavel },
    { value: 'saved', label: 'خودروهای مورد علاقه', icon: Heart },
    { value: 'compare', label: 'لیست مقایسه', icon: GitCompare },
    { value: 'history', label: 'تاریخچه', icon: History },
    { value: 'reports', label: 'گزارش و شکایت', icon: FileText },
    { value: 'requests', label: 'درخواست‌های من', icon: FileText },
    { value: 'messages', label: 'پیام‌ها', icon: MessageSquare },
    { value: 'notifications', label: 'اعلان‌ها', icon: Bell },
    { value: 'referral', label: 'دعوت از دوستان', icon: UserPlus },
    { value: 'role-change', label: 'تغییر نقش', icon: UserCog },
    { value: 'settings', label: 'پروفایل و تنظیمات', icon: Settings },
  ];

  return (
    <RoleDashboard title="پنل خریدار" sections={tabs} value={activeTab} onChange={selectTab} mobileNavigationIds={mobileTabs} primarySectionIds={primaryTabs} intro={null}>
      <TabsContent value="dashboard" className="space-y-6">
        <Card className={overviewCard}>
          <CardContent className="flex flex-col gap-4 p-5 sm:flex-row sm:items-center sm:justify-between sm:p-6">
            <div>
              <p className="text-sm text-muted-foreground">سلام {currentUser?.name || 'کاربر آزادگذر'}، خوش آمدید</p>
              <h2 className="mt-1 text-xl font-bold sm:text-2xl">انتخاب خودروی بعدی‌تان را ساده‌تر کنید</h2>
            </div>
            <Button className="shrink-0 self-start bg-[#183b56] text-white hover:bg-[#2c526d] sm:self-auto" onClick={() => navigateTo('buy')}><Search className="size-4" />جستجوی خودرو</Button>
          </CardContent>
        </Card>

        <section aria-labelledby="buyer-quick-access">
          <h2 id="buyer-quick-access" className="mb-3 text-sm font-semibold">دسترسی سریع</h2>
          <div className="grid grid-cols-2 gap-3">
            {([
              { tab: 'saved', label: 'علاقه‌مندی‌ها', Icon: Heart },
              { tab: 'notifications', label: 'اعلان‌ها', Icon: Bell },
            ]).map(({ tab, label, Icon }) => (
              <button key={tab} type="button" onClick={() => selectTab(tab)} className="group flex min-h-20 items-center gap-3 rounded-2xl border border-[#e6e0d8] bg-[#f6f3ee] p-3 text-right shadow-sm transition-colors hover:border-[#c8a06a] sm:p-4">
                <span className="grid size-10 shrink-0 place-items-center rounded-2xl bg-[#183b56]/5 text-[#183b56] group-hover:bg-[#183b56] group-hover:text-white"><Icon className="size-5" aria-hidden="true" /></span>
                <span className="text-sm font-semibold">{label}</span>
                {tab === 'notifications' && !!unreadCount && <span aria-label={unreadLabel} className="rounded-full bg-[#183b56] px-2 text-xs text-white">{toPersianNumber(unreadCount)}</span>}
              </button>
            ))}
          </div>
        </section>

        <div className="grid min-w-0 gap-5 xl:grid-cols-2">
          <Card className={overviewCard}>
            <CardHeader className={overviewCardHeader}>
              <CardTitle className="text-base">آخرین علاقه‌مندی‌ها</CardTitle>
              <Button variant="ghost" size="sm" className="text-xs" onClick={() => selectTab('saved')}>مشاهده همه <ChevronLeft className="size-3.5" /></Button>
            </CardHeader>
            <CardContent className="divide-y divide-[#e6e0d8] p-0">
              {favoritesLoading ? <p role="status" className="p-4 text-sm text-muted-foreground">در حال دریافت…</p>
                : !favoritesLoaded ? <div className="space-y-3 p-4"><p role="alert" className="text-sm text-red-700">دریافت علاقه‌مندی‌ها انجام نشد.</p><Button variant="outline" size="sm" onClick={reloadFavorites}>تلاش دوباره برای دریافت علاقه‌مندی‌ها</Button></div>
                : favoriteListings.length === 0 ? <p className="p-4 text-sm text-muted-foreground">هنوز آگهی‌ای به علاقه‌مندی‌ها اضافه نکرده‌اید.</p>
                : favoriteListings.slice(0, 3).map(listing => (
                  <button key={listing.id} type="button" className="flex w-full items-center gap-3 px-4 py-3 text-right transition-colors hover:bg-muted/40 sm:px-5"
                    onClick={() => navigateTo('vehicle-details', { vehicleId: listing.id })}>
                    <OptimizedImage src={listingImageUrl(listing)} alt="" width={96} height={64} sizes="64px" className="h-12 w-16 shrink-0 rounded-lg object-contain p-1" />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-semibold">{listing.brand_name} {listing.model_name}</span>
                      <span className="mt-1 block text-xs text-muted-foreground">{toPersianNumber(listing.production_year)} · {formatMileage(listing.mileage)}</span>
                    </span>
                    <span className="hidden shrink-0 text-xs font-semibold text-[#183b56] sm:block">{listing.price === null ? 'تماس بگیرید' : formatPrice(listing.price)}</span>
                  </button>
                ))}
            </CardContent>
          </Card>
          <RecentBuyerMessages key={currentUser?.id} onViewAll={() => selectTab('messages')} onOpen={(conversation) => {
            setInitialConversation(conversation);
            setActiveTab('messages');
          }} />
        </div>
      </TabsContent>

          <TabsContent value="saved">
            <Card>
              <CardHeader>
                <CardTitle className="text-lg">خودروهای مورد علاقه{favoriteData ? ` · ${toPersianNumber(favoriteData.count)}` : ''}</CardTitle>
              </CardHeader>
              <CardContent className="flex flex-col gap-0 p-0">
                {favoritesLoading ? (
                  <div className="p-10 text-center text-sm text-muted-foreground">
                    <Loader2 className="size-6 animate-spin mx-auto mb-2" />
                    در حال دریافت آگهی‌های ذخیره‌شده...
                  </div>
                ) : favoritesError ? <div className="space-y-3 p-6"><p role="alert" className="text-sm text-red-700">{favoritesError}</p><Button variant="outline" onClick={reloadFavorites}>تلاش دوباره</Button></div> : favoriteListings.length === 0 ? (
                  <div className="p-10 text-center">
                    <Heart className="size-10 text-muted-foreground/30 mx-auto mb-2" />
                    <p className="font-medium">هنوز آگهی‌ای ذخیره نکرده‌اید</p>
                    <Button variant="outline" className="mt-3" onClick={() => navigateTo('buy')}>مشاهده آگهی‌ها</Button>
                  </div>
                ) : favoriteListings.map((listing, index) => (
                  <div key={listing.id}>
                    <div className="flex items-center gap-4 p-4 hover:bg-muted/50 transition-colors cursor-pointer" onClick={() => navigateTo('vehicle-details', { vehicleId: listing.id })}>
                      <OptimizedImage src={listingImageUrl(listing)} alt={`${listing.brand_name} ${listing.model_name}`} width={224} height={160} sizes="112px" className="w-24 h-16 md:w-28 md:h-20 rounded-lg object-cover shrink-0" />
                      <div className="flex-1 min-w-0">
                        <h3 className="font-semibold text-sm md:text-base line-clamp-1">{listing.brand_name} {listing.model_name} {listing.trim_name}</h3>
                        <p className="text-xs text-muted-foreground mt-1">{toPersianNumber(listing.production_year)} · {listing.price === null ? 'تماس بگیرید' : formatPrice(listing.price)}</p>
                        <div className="flex items-center gap-3 mt-1.5">
                          <span className="flex items-center gap-1 text-xs text-muted-foreground">
                            <MapPin className="size-3" />{listing.city}
                          </span>
                          <span className="flex items-center gap-1 text-xs text-muted-foreground">
                            <Eye className="size-3" />{formatMileage(listing.mileage)}
                          </span>
                        </div>
                      </div>
                      <Button
                        variant="ghost"
                        size="icon"
                        className="shrink-0"
                        aria-label="حذف از علاقه‌مندی‌ها"
                        disabled={mutatingFavoriteIds.includes(listing.id)}
                        onClick={(event) => {
                          event.stopPropagation();
                          void handleRemoveFavorite(listing.id);
                        }}
                      >
                        {mutatingFavoriteIds.includes(listing.id) ? <Loader2 className="size-5 animate-spin" /> : <Heart className="size-5 fill-rose-500 text-rose-500" />}
                      </Button>
                    </div>
                    {index < favoriteListings.length - 1 && <Separator />}
                  </div>
                ))}
              </CardContent>
              <FavoritesPager page={favoritePage} next={!!favoriteData?.next} previous={!!favoriteData?.previous} disabled={favoritesLoading || !!mutatingFavoriteIds.length} onPage={setFavoritePage} />
            </Card>
          </TabsContent>

          {/* Comparison Tab */}
          <TabsContent value="compare" className="mt-6">
            {comparisonLoading ? (
              <div className="flex items-center justify-center gap-2 py-16 text-muted-foreground">
                <Loader2 className="size-5 animate-spin" />
                در حال دریافت فهرست مقایسه...
              </div>
            ) : comparisonError ? (
              <Card><CardContent className="space-y-4 py-12 text-center">
                <p role="alert" className="text-sm text-red-700">{comparisonError}</p>
                <Button variant="outline" onClick={reloadComparison}>تلاش دوباره برای دریافت مقایسه</Button>
              </CardContent></Card>
            ) : comparisonListings.length === 0 ? (
              <Card>
                <CardContent className="py-12 text-center">
                  <GitCompare className="size-10 mx-auto text-muted-foreground/40 mb-3" />
                  <p className="text-muted-foreground mb-4">{comparisonIds.length ? 'آگهی‌های انتخاب‌شده دیگر در دسترس نیستند.' : 'هنوز خودرویی برای مقایسه انتخاب نکرده‌اید.'}</p>
                  <Button onClick={() => navigateTo('comparison')}>انتخاب خودرو</Button>
                </CardContent>
              </Card>
            ) : (
              <>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                  {comparisonListings.map((listing) => (
                    <Card key={listing.id} className="hover-lift shadow-card overflow-hidden py-0">
                      <OptimizedImage
                        src={comparisonImageUrl(listing)}
                        alt={`${listing.brand_name} ${listing.model_name}`}
                        width={720}
                        height={384}
                        className="w-full h-48 object-cover"
                      />
                      <CardContent className="p-4">
                        <h3 className="font-bold text-lg">{listing.brand_name} {listing.model_name}</h3>
                        <p className="text-sm text-muted-foreground mt-1">{listing.trim_name || 'تیپ پایه'}</p>
                        <div className="grid grid-cols-2 gap-3 mt-4">
                          <div className="text-sm"><span className="text-muted-foreground">سال:</span> {toPersianNumber(listing.production_year)}</div>
                          <div className="text-sm"><span className="text-muted-foreground">کارکرد:</span> {formatMileage(listing.mileage)}</div>
                          <div className="text-sm"><span className="text-muted-foreground">گیربکس:</span> {vehicleSpecLabel('transmission', listing.transmission, listing.transmission_label)}</div>
                          <div className="text-sm"><span className="text-muted-foreground">سوخت:</span> {vehicleSpecLabel('fuel_type', listing.fuel_type, listing.fuel_type_label)}</div>
                        </div>
                        <div className="mt-4 pt-4 border-t">
                          <p className="text-lg font-bold text-primary">
                            {listing.price === null ? 'تماس بگیرید' : formatPrice(listing.price)}
                          </p>
                        </div>
                      </CardContent>
                    </Card>
                  ))}
                </div>
                <div className="flex justify-center mt-5">
                  <Button variant="outline" onClick={() => navigateTo('comparison')}>مشاهده جدول کامل مقایسه</Button>
                </div>
              </>
            )}
          </TabsContent>

          {/* History Tab */}
          <TabsContent value="reports" className="mt-6"><OrganizationCases /></TabsContent>
          <TabsContent value="history" className="mt-6">
            <ViewingHistoryPanel />
          </TabsContent>

          {/* Requests Tab */}
          <TabsContent value="requests" className="mt-6">
            <div className="space-y-8">
              <section>
                <h2 className="mb-3 text-lg font-bold">بازدیدهای حضوری من</h2>
                <VisitRequestsPanel mode="mine" />
              </section>
              <section>
                <h2 className="mb-3 text-lg font-bold">سایر درخواست‌های خدماتی</h2>
                <MyServiceRequestsPanel />
              </section>
            </div>
          </TabsContent>

          {/* Messages Tab */}
          <TabsContent value="messages">
            <Card className={overviewCard}>
              <CardHeader className={overviewCardHeader}><CardTitle className="text-lg">پیام‌ها</CardTitle></CardHeader>
              <CardContent className="p-4 sm:p-5"><ListingConversationsPanel initialConversation={initialConversation} /></CardContent>
            </Card>
          </TabsContent>

          <TabsContent value="notifications">
            <Card className={overviewCard}>
              <CardHeader className={overviewCardHeader}><CardTitle className="text-lg">اعلان‌ها</CardTitle>{unreadLabel && <p className="text-sm text-muted-foreground">{unreadLabel}</p>}</CardHeader>
              <CardContent className="p-4 sm:p-5"><NotificationList /></CardContent>
            </Card>
          </TabsContent>

          {/* Referral Tab */}
          <TabsContent value="referral" className="mt-6">
            <ReferralTab />
          </TabsContent>

          {/* Role Change Tab */}
          <TabsContent value="role-change" className="mt-6">
            <RoleChangeTab />
          </TabsContent>

          {/* Settings Tab */}
          <TabsContent value="auctions"><MyAuctionsPanel side="buying" /></TabsContent>
          <TabsContent value="settings">
            <Card className={overviewCard}>
              <CardHeader className={overviewCardHeader}>
                <CardTitle className="text-lg">پروفایل و تنظیمات</CardTitle>
              </CardHeader>
              <CardContent className="p-4 sm:p-5">
                <ProfileSettingsForm />
              </CardContent>
            </Card>
          </TabsContent>
    </RoleDashboard>
  );
}
