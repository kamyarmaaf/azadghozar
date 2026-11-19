'use client';

import { useRef, useState } from 'react';
import { Car, FileText, History, PlusCircle, Settings2, Warehouse, Wrench } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Textarea } from '@/components/ui/textarea';
import { useNavigation } from '@/stores/navigation';
import { SmartVehicleHero } from '@/components/smart-vehicle/SmartVehicleHero';

const sections = [
  { id: 'specs', label: 'مشخصات فنی', icon: Settings2 },
  { id: 'service', label: 'سوابق و خدمات', icon: Wrench },
  { id: 'documents', label: 'مدارک خودرو', icon: FileText },
  { id: 'history', label: 'تاریخچه اطلاعات', icon: History },
] as const;

const vehicleFields = [
  { label: 'برند خودرو', placeholder: 'مثلاً تویوتا' },
  { label: 'مدل خودرو', placeholder: 'مثلاً کمری' },
  { label: 'سال ساخت', placeholder: 'مثلاً ۲۰۲۴', numeric: true },
  { label: 'کارکرد (کیلومتر)', placeholder: 'مثلاً ۲۵٬۰۰۰', numeric: true },
  { label: 'رنگ', placeholder: 'مثلاً سفید' },
  { label: 'نوع سوخت', placeholder: 'مثلاً بنزینی' },
  { label: 'گیربکس', placeholder: 'مثلاً اتوماتیک' },
  { label: 'نوع بدنه', placeholder: 'مثلاً سدان' },
] as const;

export function SmartVehicleIDPage() {
  const intent = useNavigation((state) => state.pageData?.intent);
  const [showForm, setShowForm] = useState(intent === 'add');
  const garage = useRef<HTMLElement>(null);

  return <div className="min-h-screen" dir="rtl">
    <SmartVehicleHero onAdd={() => setShowForm(true)} onShowGarage={() => garage.current?.scrollIntoView({ block: 'start' })} />
    <section ref={garage} aria-labelledby="garage-title" className="scroll-mt-24 bg-white py-8 sm:py-10 lg:py-16">
      <div className="mx-auto w-full max-w-[84rem] px-4 sm:px-6 lg:px-10">
        <h2 id="garage-title" className="mb-6 flex items-center gap-2 text-2xl font-bold text-brand">
          <Warehouse className="size-7 text-gold" />گاراژ دیجیتال من
        </h2>
        <Card className="border-dashed">
          <CardContent className="space-y-3 py-8 text-center">
            <Car className="mx-auto size-8 text-gold" />
            <h3 className="font-bold text-brand">پیش‌نمایش شناسنامه خودرو</h3>
            <p className="text-sm text-muted-foreground">ثبت خودرو و ذخیرهٔ سوابق و مدارک هنوز فعال نیست.</p>
            <Button variant="outline" onClick={() => setShowForm(true)}><PlusCircle className="size-4" />مشاهده فرم ثبت خودرو</Button>
          </CardContent>
        </Card>
      </div>
    </section>

    <Dialog open={showForm} onOpenChange={setShowForm}>
      <DialogContent dir="rtl" className="max-h-[90dvh] overflow-y-auto sm:max-w-xl">
        <DialogHeader className="text-right">
          <DialogTitle>ثبت خودرو جدید</DialogTitle>
          <DialogDescription>پیش‌نمایش فرم شناسنامه. اطلاعات واردشده ذخیره نمی‌شود.</DialogDescription>
        </DialogHeader>
        <Tabs defaultValue="specs" dir="rtl">
          <TabsList aria-label="بخش‌های شناسنامه" className="grid h-auto w-full grid-cols-2 sm:grid-cols-4">
            {sections.map(({ id, label, icon: Icon }) => (
              <TabsTrigger key={id} value={id} className="h-auto min-h-9 min-w-0 gap-1 whitespace-normal text-xs">
                <Icon className="size-3.5 shrink-0" />{label}
              </TabsTrigger>
            ))}
          </TabsList>
          <TabsContent value="specs" className="grid grid-cols-1 gap-3 pt-2 min-[420px]:grid-cols-2">
            {vehicleFields.map((field) => <label key={field.label} className="grid gap-1.5 text-sm">
              {field.label}
              <Input placeholder={field.placeholder} inputMode={'numeric' in field ? 'numeric' : undefined} />
            </label>)}
          </TabsContent>
          <TabsContent value="service" className="space-y-3 pt-2">
            <label className="grid gap-1.5 text-sm">عنوان سرویس<Input placeholder="مثلاً تعویض روغن" /></label>
            <label className="grid gap-1.5 text-sm">تاریخ انجام<Input type="date" /></label>
            <label className="grid gap-1.5 text-sm">توضیحات<Textarea /></label>
          </TabsContent>
          <TabsContent value="documents" className="space-y-3 pt-2">
            <label className="grid gap-1.5 text-sm">عنوان مدرک<Input placeholder="مثلاً کارت خودرو" /></label>
            <p className="rounded-lg border border-dashed p-3 text-sm text-muted-foreground">بارگذاری مدرک پس از اتصال سرویس ذخیره‌سازی فعال می‌شود.</p>
          </TabsContent>
          <TabsContent value="history" className="pt-2">
            <p className="rounded-lg border border-dashed p-3 text-sm text-muted-foreground">تغییرات ثبت‌شدهٔ پرونده در این بخش نمایش داده می‌شوند.</p>
          </TabsContent>
        </Tabs>
        <Button disabled>ذخیرهٔ شناسنامه</Button>
      </DialogContent>
    </Dialog>
  </div>;
}
