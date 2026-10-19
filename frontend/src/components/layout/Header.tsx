'use client';

import { useEffect, useId, useState } from 'react';
import { Menu, ChevronDown, LogOut, LayoutDashboard, Heart, GitCompareArrows, PlusCircle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Sheet, SheetTrigger, SheetContent, SheetHeader, SheetTitle, SheetDescription } from '@/components/ui/sheet';
import { DropdownMenu, DropdownMenuTrigger, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuLabel } from '@/components/ui/dropdown-menu';
import { useNavigation, type PageId } from '@/stores/navigation';
import { useAuth, roleLabels } from '@/stores/auth';
import { useComparison } from '@/stores/comparison';
import { OptimizedImage } from '@/components/ui/optimized-image';
import { isUpcomingPage } from '@/lib/feature-status';
import styles from './header.module.css';

interface NavLink { label: string; pageId: PageId; data?: Record<string, unknown> }
interface NavItem { label: string; pageId?: PageId; children?: NavLink[] }
const navItems: NavItem[] = [
  { label: 'خانه', pageId: 'home' },
  { label: 'خرید خودرو', children: [
    { label: 'همه خودروها', pageId: 'buy' },
    { label: 'خودروهای گذر موقت', pageId: 'buy', data: { listingFilters: { plateType: 'temporary-import' } } },
    { label: 'خودروهای پلاک منطقه', pageId: 'buy', data: { listingFilters: { plateType: 'free-zone' } } },
    { label: 'فروش فوری', pageId: 'instant-sale' }, { label: 'فروش ویژه', pageId: 'special-sale' },
    { label: 'نمایندگی‌ها', pageId: 'dealerships' }, { label: 'گالری‌ها', pageId: 'galleries' },
    { label: 'علاقه‌مندی‌ها', pageId: 'favorites' }, { label: 'مقایسه خودروها', pageId: 'comparison' },
  ] },
  { label: 'فروش خودرو', pageId: 'sell' },
  { label: 'خدمات', children: [
    { label: 'انتقال مالکیت', pageId: 'ownership-transfer' }, { label: 'حمل و نقل', pageId: 'transportation' },
    { label: 'درخواست بازرسی', pageId: 'inspection' }, { label: 'مشاوره تخصصی', pageId: 'consultation' },
    { label: 'شناسنامه هوشمند', pageId: 'smart-id' },
  ] },
  { label: 'تعرفه‌ها', pageId: 'tariffs' },
  { label: 'وبلاگ', children: [{ label: 'وبلاگ', pageId: 'blog' }, { label: 'ویدیوهای بررسی', pageId: 'videos' }] },
];

function Upcoming({ page }: { page?: PageId }) {
  return page && isUpcomingPage(page) ? <span className={styles.upcoming}>به‌زودی</span> : null;
}

export function Header() {
  const { navigateTo, currentPage } = useNavigation();
  const { isAuthenticated, currentUser, logout, _hasHydrated } = useAuth();
  const comparisonCount = useComparison((state) => state.selectedIds.length);
  const [scrolled, setScrolled] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const signedIn = _hasHydrated && isAuthenticated && Boolean(currentUser);
  const accountAvatarImage = currentUser
    ? currentUser.role === 'gallery' || currentUser.role === 'agency' ? currentUser.businessLogo
      : currentUser.profilePhoto
    : '';
  const go = (page: PageId, data?: Record<string, unknown>) => { navigateTo(page, data); setMobileOpen(false); };

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 10);
    onScroll(); window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  const accountAvatar = <Avatar className="size-7"><AvatarImage src={accountAvatarImage || undefined} alt="تصویر حساب" /><AvatarFallback className="bg-[#eee7db] text-xs font-bold text-[#183b56]">{currentUser?.avatar || 'آ'}</AvatarFallback></Avatar>;
  return <header dir="rtl" className={`${styles.header} ${scrolled ? styles.scrolled : ''}`}>
    <div className={styles.container}><div className={styles.row}>
      <button type="button" onClick={() => go('home')} className={styles.logo} aria-label="صفحه اصلی آزادگذر">
        <OptimizedImage src="/logo.png" alt="" width={112} height={36} sizes="108px" className="h-9 w-auto object-contain" priority />
        <span>آزاد گذر</span>
      </button>
      <nav className={styles.desktopNav} aria-label="ناوبری اصلی">
        {navItems.map((item) => item.children ? <DropdownMenu key={item.label} dir="rtl">
          <DropdownMenuTrigger asChild><button className={styles.navButton} type="button">{item.label}<ChevronDown size={13} aria-hidden="true" /></button></DropdownMenuTrigger>
          <DropdownMenuContent align="start" sideOffset={12} className={styles.dropdown}>
            {item.children.map((child) => <DropdownMenuItem key={child.label} onSelect={() => go(child.pageId, child.data)} className={styles.menuItem}>
              {child.label}{child.pageId === 'comparison' && comparisonCount > 0 && <span className={styles.count}>{comparisonCount.toLocaleString('fa-IR')}</span>}<Upcoming page={child.pageId} />
            </DropdownMenuItem>)}
          </DropdownMenuContent>
        </DropdownMenu> : <button key={item.label} className={styles.navButton} type="button" aria-current={currentPage === item.pageId ? 'page' : undefined} onClick={() => item.pageId && go(item.pageId)}>{item.label}<Upcoming page={item.pageId} /></button>)}
      </nav>
      <div className={styles.desktopAccount}>
        {signedIn && currentUser ? <DropdownMenu dir="rtl">
          <DropdownMenuTrigger asChild><button type="button" className={styles.account} aria-label={`حساب کاربری ${currentUser.name}`}>{accountAvatar}<span>{currentUser.name}</span><ChevronDown size={13} /></button></DropdownMenuTrigger>
          <DropdownMenuContent align="end" sideOffset={12} className={styles.dropdown}>
            <DropdownMenuLabel className="px-3 py-2"><p className="text-sm font-semibold">{currentUser.name}</p><p className="mt-1 text-xs font-normal text-muted-foreground">{roleLabels[currentUser.role]}</p></DropdownMenuLabel><DropdownMenuSeparator />
            <DropdownMenuItem className={styles.menuItem} onSelect={() => go(currentUser.dashboardPage)}><LayoutDashboard size={16} />داشبورد</DropdownMenuItem>
            <DropdownMenuItem className={styles.menuItem} onSelect={() => go('sell')}><PlusCircle size={16} />ثبت آگهی</DropdownMenuItem>
            <DropdownMenuItem className={styles.menuItem} onSelect={() => go('favorites')}><Heart size={16} />مورد علاقه‌ها</DropdownMenuItem>
            <DropdownMenuItem className={styles.menuItem} onSelect={() => go('comparison')}><GitCompareArrows size={16} />مقایسه خودروها {comparisonCount > 0 && <span className={styles.count}>{comparisonCount.toLocaleString('fa-IR')}</span>}</DropdownMenuItem>
            <DropdownMenuSeparator /><DropdownMenuItem className={`${styles.menuItem} text-red-700 focus:text-red-700`} onSelect={logout}><LogOut size={16} />خروج از حساب</DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu> : <button type="button" className={styles.login} onClick={() => go('login')}>ورود و ثبت‌نام</button>}
      </div>
      <div className={styles.mobileControls}>
        <Sheet open={mobileOpen} onOpenChange={setMobileOpen}>
          <SheetTrigger asChild><button type="button" className={styles.menuTrigger} aria-label="باز کردن منو"><Menu size={22} /></button></SheetTrigger>
          <SheetContent dir="rtl" side="right" className={styles.sheet} overlayClassName={styles.sheetOverlay}>
            <SheetHeader className={styles.sheetHeader}><SheetTitle className="flex items-center justify-center gap-2 text-[#183b56]"><OptimizedImage src="/logo.png" alt="" width={96} height={36} className="h-8 w-auto object-contain" />منوی آزادگذر</SheetTitle><SheetDescription className="sr-only">دسترسی به صفحات و حساب کاربری آزادگذر</SheetDescription></SheetHeader>
            <nav aria-label="ناوبری موبایل" className={styles.mobileNav}>
              {navItems.map((item) => item.children ? <MobileSubmenu key={item.label} item={item} onSelect={go} comparisonCount={comparisonCount} /> : <button key={item.label} type="button" className={styles.mobileLink} aria-current={currentPage === item.pageId ? 'page' : undefined} onClick={() => item.pageId && go(item.pageId)}>{item.label}<Upcoming page={item.pageId} /></button>)}
            </nav>
            <div className={styles.mobileActions}>
              {signedIn && currentUser && <div className="mb-2 flex items-center gap-3">{accountAvatar}<div><p className="text-sm font-semibold">{currentUser.name}</p><p className="mt-1 text-xs text-muted-foreground">{roleLabels[currentUser.role]}</p></div></div>}
              <Button variant="outline" onClick={() => go('sell')}>ثبت آگهی خودرو</Button>
              <div className="grid grid-cols-2 gap-2"><Button size="sm" variant="ghost" onClick={() => go('favorites')}><Heart size={15} />علاقه‌مندی‌ها</Button><Button size="sm" variant="ghost" onClick={() => go('comparison')}><GitCompareArrows size={15} />مقایسه {comparisonCount > 0 ? comparisonCount.toLocaleString('fa-IR') : ''}</Button></div>
              {signedIn && currentUser ? <><Button variant="outline" onClick={() => go(currentUser.dashboardPage)}>داشبورد</Button><Button variant="ghost" className="text-red-700" onClick={() => { logout(); setMobileOpen(false); }}><LogOut size={16} />خروج از حساب</Button></> : <Button variant="outline" onClick={() => go('login')}>ورود و ثبت‌نام</Button>}
            </div>
          </SheetContent>
        </Sheet>
        <button type="button" className={styles.login} onClick={() => go(signedIn && currentUser ? currentUser.dashboardPage : 'login')}>{signedIn ? 'حساب کاربری' : 'ورود و ثبت‌نام'}</button>
      </div>
    </div></div>
  </header>;
}

function MobileSubmenu({ item, onSelect, comparisonCount }: { item: NavItem; onSelect: (page: PageId, data?: Record<string, unknown>) => void; comparisonCount: number }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  return <div><button type="button" className={styles.mobileLink} aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)}>{item.label}<ChevronDown size={16} className={open ? 'rotate-180 transition-transform motion-reduce:transition-none' : 'transition-transform motion-reduce:transition-none'} /></button>
    <div id={id} hidden={!open} className={styles.mobileChildren}>{item.children?.map((child) => <button type="button" key={child.label} onClick={() => onSelect(child.pageId, child.data)}>{child.label}{child.pageId === 'comparison' && comparisonCount > 0 && <span className={styles.count}>{comparisonCount.toLocaleString('fa-IR')}</span>}<Upcoming page={child.pageId} /></button>)}</div>
  </div>;
}
