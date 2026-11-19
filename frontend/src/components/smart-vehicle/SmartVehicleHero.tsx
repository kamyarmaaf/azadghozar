import Image from 'next/image';
import { FileText, History, PlusCircle, Settings2, Sparkles, Warehouse, Wrench } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

export function SmartVehicleHero({ onAdd, onShowGarage }: { onAdd: () => void; onShowGarage: () => void }) {
  return (
    <section className="relative isolate overflow-hidden border-b border-[#183b56]/10 bg-[#f7f5f0]">
        <Image
          src="/images/smart-vehicle-id-hero-v1.webp"
          alt="خودروی هوشمند آزادگذر"
          fill
          priority
          sizes="100vw"
          className="hidden object-cover object-center contrast-[1.12] saturate-[1.08] brightness-[0.98] lg:block"
        />
        <div className="absolute inset-0 hidden bg-[linear-gradient(to_left,rgba(247,245,240,0.94)_0%,rgba(247,245,240,0.62)_27%,rgba(247,245,240,0.12)_46%,transparent_60%)] lg:block" aria-hidden="true" />
        <div className="absolute -right-24 -top-28 size-80 rounded-full bg-[#c8a06a]/10 blur-3xl lg:hidden" aria-hidden="true" />

        <div className="mx-auto w-full max-w-[84rem] px-4 sm:px-6 lg:px-10 relative z-10 grid gap-7 py-9 sm:py-12 lg:min-h-[540px] lg:grid-cols-[1fr_1.05fr] lg:items-center lg:gap-8 lg:py-16">
          <div className="order-1 max-w-2xl text-right lg:col-start-1">
            <div className="mb-5 inline-flex items-center gap-2 rounded-full border border-[#c8a06a]/25 bg-white/85 px-3.5 py-1.5 shadow-[0_6px_20px_rgba(31,35,40,0.05)] backdrop-blur-sm">
              <Sparkles className="size-4 text-[#c8a06a]" aria-hidden="true" />
              <span className="text-xs font-medium text-[#686f73] sm:text-sm">پرونده دیجیتال هوشمند خودرو</span>
            </div>
            <h1 className="text-3xl font-black leading-[1.35] text-[#183b56] sm:text-4xl lg:text-5xl">
              شناسنامه هوشمند <span className="text-[#b68443]">آزادگذر</span>
            </h1>
            <p className="mt-4 max-w-xl text-sm leading-7 text-[#686f73] sm:text-base sm:leading-8 lg:text-lg">
              تمام اطلاعات خودروی شما، در یک هویت دیجیتال ماندگار. مشخصات، سوابق سرویس و مدارک را در پرونده شخصی خودرو ثبت کنید.
            </p>
            <div className="mt-7 flex flex-col gap-3 sm:flex-row sm:flex-wrap">
              <Button
                onClick={onAdd}
                className="h-12 rounded-xl bg-[#183b56] px-7 text-sm font-semibold text-white shadow-[0_8px_22px_rgba(24,59,86,0.16)] hover:bg-[#122f46] sm:text-base"
              >
                <PlusCircle className="ml-2 size-5" />ثبت خودرو جدید
              </Button>
              <Button
                className="h-12 rounded-xl border border-[#c8a06a]/35 bg-[#c8a06a] px-7 text-sm font-semibold text-white shadow-[0_8px_22px_rgba(200,160,106,0.18)] hover:bg-[#b58d55] sm:text-base"
                onClick={onShowGarage}
              >
                <Warehouse className="ml-2 size-5" />مشاهده شناسنامه من
              </Button>
            </div>
          </div>

          <div className="order-2 lg:col-start-2 lg:row-start-1">
            <div className="relative aspect-[16/10] overflow-hidden rounded-[26px] border border-white/70 bg-[#f7f5f0] shadow-[0_18px_50px_rgba(31,35,40,0.08)] lg:aspect-auto lg:min-h-[400px] lg:overflow-visible lg:border-0 lg:bg-transparent lg:shadow-none">
              <Image
                src="/images/smart-vehicle-id-hero-v1.webp"
                alt="خودرو با خطوط دیجیتال طلایی"
                fill
                priority
                sizes="(max-width: 1023px) 100vw, 50vw"
                className="object-cover object-left lg:hidden"
              />

              <div className="absolute inset-x-3 bottom-3 grid grid-cols-2 gap-2.5 sm:inset-x-5 sm:bottom-5 lg:inset-0 lg:block">
                {[
                  { icon: Settings2, label: 'مشخصات فنی', position: 'lg:right-[8%] lg:top-[7%]' },
                  { icon: Wrench, label: 'سوابق و خدمات', position: 'lg:left-[1%] lg:top-[13%]' },
                  { icon: FileText, label: 'مدارک خودرو', position: 'lg:right-[1%] lg:bottom-[9%]' },
                  { icon: History, label: 'تاریخچه اطلاعات', position: 'lg:left-[8%] lg:bottom-[5%]' },
                ].map(({ icon: Icon, label, position }) => (
                  <div
                    key={label}
                    className={cn(
                      'flex min-w-0 items-center gap-2 rounded-xl border border-white/75 bg-white/80 p-2.5 shadow-[0_8px_24px_rgba(31,35,40,0.08)] backdrop-blur-md sm:gap-2.5 sm:rounded-2xl sm:p-3 lg:absolute lg:w-[178px]',
                      position,
                    )}
                  >
                    <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-[#c8a06a]/12 text-[#b68443] sm:size-10 sm:rounded-xl">
                      <Icon className="size-4 sm:size-5" strokeWidth={1.7} aria-hidden="true" />
                    </span>
                    <span className="truncate text-[10px] font-semibold text-[#183b56] sm:text-xs lg:whitespace-normal">{label}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      </section>
  );
}
