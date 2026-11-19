'use client';

import React, { useRef, useState } from 'react';
import { CalendarCheck, Check, ChevronLeft, Copy, FileText, Truck, ClipboardCheck, MessageSquare, FileSearch, Search, Handshake, Send, Loader2 } from 'lucide-react';
import { useNavigation } from '@/stores/navigation';
import { useAuth } from '@/stores/auth';
import { createServiceRequest, serviceRequestNames, type ServiceRequestRecord, type ServiceRequestType } from '@/lib/service-request-api';
import { ServiceRequestTrackingForm } from '@/components/services/ServiceRequestTrackingForm';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs';
import {
  Breadcrumb,
  BreadcrumbList,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from '@/components/ui/breadcrumb';

const services = [
  {
    id: 'transfer',
    detailsPlaceholder: 'مدل خودرو، نوع پلاک و مرحلهٔ فعلی انتقال را بنویسید.',
    icon: FileText,
    description: 'برای بررسی و هماهنگی انتقال مالکیت خودروهای منطقه آزاد و واردات موقت، درخواست خود را ثبت کنید. کارشناس جزئیات درخواست را بررسی می‌کند و وضعیت و زمان هماهنگ‌شده را می‌توانید با کد پیگیری ببینید.',
    color: 'text-[#183B56]',
    bgColor: 'bg-[#183B56]/10',
  },
  {
    id: 'transport',
    detailsPlaceholder: 'شهر مبدأ، شهر مقصد و تاریخ پیشنهادی حمل را بنویسید.',
    icon: Truck,
    description: 'درخواست حمل خودرو را با مبدأ و مقصد ثبت کنید. تیم خدمات جزئیات را بررسی می‌کند و پس از هماهنگی، نوبت در بخش پیگیری نمایش داده می‌شود.',
    color: 'text-[#9A7444]',
    bgColor: 'bg-[#C8A06A]/15',
  },
  {
    id: 'inspection',
    detailsPlaceholder: 'مدل، شهر و بخش‌های خودرو را که می‌خواهید بررسی شوند بنویسید.',
    icon: ClipboardCheck,
    description: 'درخواست بازرسی خودرو را ثبت کنید تا در صف بررسی قرار بگیرد؛ نوبت و نتیجه بعداً توسط مسئول مربوط بررسی می‌شوند.',
    color: 'text-[#183B56]',
    bgColor: 'bg-[#183B56]/10',
  },
  {
    id: 'consultation',
    detailsPlaceholder: 'موضوع مشاوره، بودجه یا خودروهای مدنظرتان را بنویسید.',
    icon: MessageSquare,
    description: 'درخواست مشاوره را در سامانه ثبت کنید؛ قیمت و زمان پاسخگویی هنوز نهایی نشده‌اند.',
    color: 'text-[#9A7444]',
    bgColor: 'bg-[#C8A06A]/15',
  },
  {
    id: 'document_check',
    detailsPlaceholder: 'نوع مدرک و موضوعی را که نیاز به بررسی دارد بنویسید.',
    icon: FileSearch,
    description: 'درخواست بررسی مدارک ثبت می‌شود؛ استعلام خودکار اصالت مدارک هنوز به سرویس‌های بیرونی متصل نیست.',
    color: 'text-[#183B56]',
    bgColor: 'bg-[#183B56]/10',
  },
  {
    id: 'status_check',
    detailsPlaceholder: 'نوع پلاک و موضوع بررسی، مانند وضعیت تردد، را بنویسید.',
    icon: Search,
    description: 'درخواست استعلام وضعیت ثبت می‌شود؛ استعلام آنی خلافی و وضعیت پلاک هنوز فعال نیست.',
    color: 'text-[#9A7444]',
    bgColor: 'bg-[#C8A06A]/15',
  },
  {
    id: 'buy_assist',
    detailsPlaceholder: 'مدل دلخواه، بودجه و شهر موردنظر را بنویسید.',
    icon: Handshake,
    description: 'درخواست همراهی در خرید را ثبت کنید؛ فرایند ارائه خدمت پس از بررسی و هماهنگی مشخص می‌شود.',
    color: 'text-[#183B56]',
    bgColor: 'bg-[#183B56]/10',
  },
  {
    id: 'sell_assist',
    detailsPlaceholder: 'مدل، سال ساخت، شهر و نیازتان برای فروش را بنویسید.',
    icon: Send,
    description: 'درخواست همراهی در فروش را ثبت کنید؛ قیمت‌گذاری و عکاسی خودکار هنوز متصل نیستند.',
    color: 'text-[#9A7444]',
    bgColor: 'bg-[#C8A06A]/15',
  },
] as const;

const vehicleTypes = ['سواری', 'شاسی‌بلند', 'کراس‌اوور', 'کوپه', 'پیکاپ', 'وانت'];

const serviceSteps = [
  { title: 'ثبت درخواست', description: 'مشخصات خودرو و شماره تماس', icon: FileText },
  { title: 'بررسی درخواست', description: 'بررسی و ارجاع به کارشناس', icon: ClipboardCheck },
  { title: 'هماهنگی نوبت', description: 'نمایش زمان پس از هماهنگی', icon: CalendarCheck },
  { title: 'پیگیری وضعیت', description: 'با کد پیگیری و شماره موبایل', icon: Search },
];

function ServiceForm({ service, listingId, onTrack }: {
  service: (typeof services)[number];
  listingId?: number;
  onTrack: (request: ServiceRequestRecord) => void;
}) {
  const serviceId = service.id;
  const currentUser = useAuth((state) => state.currentUser);
  const [name, setName] = useState(() => currentUser?.name || '');
  const [phone, setPhone] = useState(() => currentUser?.phoneNumber || '');
  const [vehicleType, setVehicleType] = useState('');
  const [details, setDetails] = useState('');
  const [receipt, setReceipt] = useState<ServiceRequestRecord | null>(null);
  const [copyMessage, setCopyMessage] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const submittingLock = useRef(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submittingLock.current) return;
    submittingLock.current = true;
    setSubmitting(true);
    setError('');
    try {
      const request = await createServiceRequest({
        serviceType: serviceId,
        contactName: name,
        contactPhone: phone,
        vehicleType,
        details,
        listing: listingId,
      });
      if (!request.id) throw new Error('کد پیگیری از سرور دریافت نشد.');
      setReceipt(request);
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : 'ثبت درخواست انجام نشد.');
    } finally {
      submittingLock.current = false;
      setSubmitting(false);
    }
  };

  return (
    <Card className="border-[#E7E3DC] py-0 shadow-premium">
      <div className="p-5 sm:p-6">
        <h3 className="mb-1 text-base font-bold">فرم {serviceRequestNames[serviceId]}</h3>
        <p className="text-sm text-muted-foreground mb-5">
          درخواست شما برای بررسی ثبت می‌شود؛ کارشناس و زمان خدمت پس از هماهنگی تعیین می‌شوند.
        </p>

        {listingId && <p className="mb-4 text-sm">درخواست مرتبط با آگهی شماره {listingId.toLocaleString("fa-IR")}</p>}
        {receipt ? (
          <div className="flex flex-col items-center py-8 text-center">
            <div className="w-16 h-16 rounded-full bg-emerald-100 flex items-center justify-center mb-4">
              <Check className="size-8 text-emerald-700" />
            </div>
            <h4 role="status" className="mb-1 text-lg font-bold">درخواست شما ثبت شد</h4>
            <p className="text-sm text-muted-foreground">وضعیت فعلی {receipt.status_label}</p>
            <div className="mt-3 w-full rounded-lg bg-muted px-3 py-2">
              <p className="mb-1 text-xs">کد پیگیری</p>
              <bdi dir="ltr" className="block select-all break-all font-mono text-xs sm:text-sm">{receipt.id}</bdi>
            </div>
            <div className="mt-4 flex flex-wrap justify-center gap-2">
              <Button variant="outline" onClick={async () => {
                try { await navigator.clipboard.writeText(receipt.id); setCopyMessage('کد پیگیری کپی شد.'); }
                catch { setCopyMessage('کپی خودکار ممکن نشد. می‌توانید کد را از روی صفحه کپی کنید.'); }
              }}><Copy className="size-4" />کپی کد</Button>
              <Button className="bg-[#183B56] text-white hover:bg-[#2C526D]" onClick={() => onTrack(receipt)}>پیگیری درخواست</Button>
              <Button variant="ghost" onClick={() => { setReceipt(null); setCopyMessage(''); setVehicleType(''); setDetails(''); }}>ثبت درخواست دیگر</Button>
            </div>
            {copyMessage && <p role="status" className="mt-2 text-xs text-muted-foreground">{copyMessage}</p>}
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4">
            {error && <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{error}</div>}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label htmlFor={`${serviceId}-name`}>نام و نام خانوادگی</Label>
                <Input
                  id={`${serviceId}-name`}
                  placeholder="نام خود را وارد کنید"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  autoComplete="name"
                  maxLength={120}
                  required
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor={`${serviceId}-phone`}>شماره تماس</Label>
                <Input
                  id={`${serviceId}-phone`}
                  placeholder="۰۹۱۲۳۴۵۶۷۸۹"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  dir="ltr"
                  type="tel"
                  autoComplete="tel"
                  maxLength={20}
                  required
                />
              </div>
            </div>
            <div className="space-y-2">
              <Label htmlFor={`${serviceId}-vehicle`}>نوع خودرو</Label>
              <select
                id={`${serviceId}-vehicle`}
                className="flex h-9 w-full rounded-md border border-input bg-transparent px-3 py-1 text-sm shadow-xs transition-[color,box-shadow] focus-visible:border-ring focus-visible:ring-ring/50 focus-visible:ring-[3px] outline-none"
                value={vehicleType}
                onChange={(e) => setVehicleType(e.target.value)}
                required
              >
                <option value="">انتخاب کنید</option>
                {vehicleTypes.map((vt) => (
                  <option key={vt} value={vt}>{vt}</option>
                ))}
              </select>
            </div>
            <div className="space-y-2">
              <Label htmlFor={`${serviceId}-details`}>جزئیات درخواست</Label>
              <Textarea
                id={`${serviceId}-details`}
                placeholder={service.detailsPlaceholder}
                value={details}
                onChange={(e) => setDetails(e.target.value)}
                rows={4}
                maxLength={3000}
              />
            </div>
            <Button type="submit" className="w-full bg-[#183B56] text-white hover:bg-[#2C526D]" disabled={submitting}>
              {submitting ? 'در حال ثبت...' : 'ثبت درخواست'}
              {submitting ? <Loader2 className="size-4 animate-spin" /> : <Send className="size-4" />}
            </Button>
          </form>
        )}
      </div>
    </Card>
  );
}

export function ServicesPage() {
  const { navigateTo, currentPage, pageData } = useNavigation();
  const listingId = Number(pageData?.listingId) || undefined;
  const routeTabs: Partial<Record<string, ServiceRequestType>> = {
    'ownership-transfer': 'transfer',
    transportation: 'transport',
    inspection: 'inspection',
    consultation: 'consultation',
  };
  const defaultTab = routeTabs[currentPage] || 'transfer';
  const [trackingSeed, setTrackingSeed] = useState<ServiceRequestRecord | null>(null);
  const trackingSection = useRef<HTMLDivElement>(null);

  function openTracking(request?: ServiceRequestRecord) {
    if (request) setTrackingSeed(request);
    window.requestAnimationFrame(() => {
      trackingSection.current?.scrollIntoView({ block: 'start' });
      trackingSection.current?.querySelector('input')?.focus({ preventScroll: true });
    });
  }

  return (
    <section dir="rtl" className="min-h-screen bg-[#F7F5F0]">
      <div className="mx-auto max-w-[84rem] px-4 py-6 sm:px-6 md:px-8 xl:px-10">
        <Breadcrumb className="mb-6">
          <BreadcrumbList>
            <BreadcrumbItem>
              <BreadcrumbLink asChild><button type="button" onClick={() => navigateTo('home')}>خانه</button></BreadcrumbLink>
            </BreadcrumbItem>
            <BreadcrumbSeparator><ChevronLeft /></BreadcrumbSeparator>
            <BreadcrumbItem>
              <BreadcrumbPage>خدمات</BreadcrumbPage>
            </BreadcrumbItem>
          </BreadcrumbList>
        </Breadcrumb>

        <div className="mb-8">
          <h1 className="text-2xl md:text-3xl font-bold">خدمات تخصصی آزاد گذر</h1>
          <p className="text-muted-foreground text-sm md:text-base mt-1">
            مجموعه کاملی از خدمات تخصصی برای خرید و فروش خودرو
          </p>
        </div>

        <Tabs dir="rtl" defaultValue={defaultTab} className="w-full">
          <TabsList className="flex h-auto max-w-full flex-wrap justify-start gap-1 bg-[#E7E3DC] p-1">
            {services.map((service) => {
              const Icon = service.icon;
              return (
                <TabsTrigger
                  key={service.id}
                  value={service.id}
                  className="flex grow-0 items-center gap-1.5 px-2 text-xs data-[state=active]:text-[#183B56] data-[state=active]:shadow-sm sm:px-3 sm:text-sm"
                >
                  <Icon className={service.color} />
                  <span>{serviceRequestNames[service.id]}</span>
                </TabsTrigger>
              );
            })}
          </TabsList>

          {services.map((service) => {
            const Icon = service.icon;
            return (
              <TabsContent key={service.id} value={service.id} className="mt-6">
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                  <div className="space-y-4">
                    <div className="flex items-center gap-3">
                      <div className={`p-3 rounded-xl ${service.bgColor}`}>
                        <Icon className={`size-6 ${service.color}`} />
                      </div>
                      <div>
                        <h2 className="text-xl font-bold">{serviceRequestNames[service.id]}</h2>
                      </div>
                    </div>
                    <p className="text-muted-foreground leading-7">{service.description}</p>
                    <div className="grid grid-cols-2 gap-3 pt-2">
                      {serviceSteps.map(({ title, description, icon: StepIcon }) => (
                        <Card key={title} className="items-center gap-2 border-[#E7E3DC] px-3 py-4 text-center shadow-card">
                          <StepIcon className="size-5 text-[#9A7444]" />
                          <h3 className="text-sm font-bold text-[#183B56] sm:text-base">{title}</h3>
                          <p className="text-xs leading-6 text-muted-foreground">{description}</p>
                        </Card>
                      ))}
                    </div>
                    <Button variant="outline" onClick={() => openTracking()}><Search className="size-4" />پیگیری درخواست قبلی</Button>
                  </div>
                  <ServiceForm service={service} listingId={service.id === defaultTab ? listingId : undefined} onTrack={openTracking} />
                </div>
              </TabsContent>
            );
          })}
        </Tabs>
        <div ref={trackingSection} className="mt-8 scroll-mt-28">
          <ServiceRequestTrackingForm key={trackingSeed?.id} initialCode={trackingSeed?.id} initialPhone={trackingSeed?.contact_phone} />
        </div>
      </div>
    </section>
  );
}
