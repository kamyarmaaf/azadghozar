'use client';

import { useMemo, useState } from 'react';
import { TZDate } from 'react-day-picker';
import { CalendarDays } from 'lucide-react';
import { useClock } from '@/hooks/use-clock';
import { Calendar } from '@/components/ui/calendar';
import { Button } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import type { ContentRow } from '@/lib/admin-content-api';
import { toPersianNumber } from '@/lib/utils';

const zone = 'Asia/Tehran';
const dateTime = new Intl.DateTimeFormat('fa-IR-u-ca-persian', { timeZone: zone, dateStyle: 'medium', timeStyle: 'short', hourCycle: 'h23' });
export const publicationLabels: Record<string, string> = { draft: 'پیش‌نویس', published: 'منتشرشده', scheduled: 'زمان‌بندی‌شده', archived: 'بایگانی‌شده' };
export function formatPublicationTime(value: unknown) {
  const date = typeof value === 'string' ? new Date(value) : null;
  return date && Number.isFinite(date.getTime()) ? dateTime.format(date) : '';
}

export function ContentPublicationFields({ selected, disabled }: { selected: ContentRow; disabled: boolean }) {
  const initialMode = typeof selected.publication_state === 'string' && publicationLabels[selected.publication_state] ? selected.publication_state : selected.is_archived ? 'archived' : selected.is_published ? 'published' : 'draft';
  const current = initialMode === 'scheduled' && typeof selected.published_at === 'string' ? new TZDate(selected.published_at, zone) : undefined;
  const [mode, setMode] = useState(initialMode);
  const [day, setDay] = useState<Date | undefined>(current);
  const [hour, setHour] = useState(current ? String(current.getHours()).padStart(2, '0') : '');
  const [minute, setMinute] = useState(current ? String(current.getMinutes()).padStart(2, '0') : '');
  const [open, setOpen] = useState(false);
  const now = useClock();
  const schedule = useMemo(() => {
    if (!day || !hour || !minute) return '';
    const tehranDay = new TZDate(day, zone);
    return new TZDate(tehranDay.getFullYear(), tehranDay.getMonth(), tehranDay.getDate(), Number(hour), Number(minute), zone).toISOString();
  }, [day, hour, minute]);

  return <div className="space-y-4 rounded-xl border bg-muted/10 p-4 sm:col-span-2">
    <h4 className="font-bold">انتشار و بایگانی</h4>
    <label className="grid max-w-sm gap-2 text-sm">وضعیت محتوا
      <select aria-label="وضعیت انتشار محتوا" name="publication_state" className="h-10 min-w-0 rounded-lg border bg-background px-3" disabled={disabled} value={mode} onChange={event => setMode(event.target.value)}>
        {Object.entries(publicationLabels).map(([key, title]) => <option key={key} value={key}>{title}</option>)}
      </select>
    </label>
    {mode === 'scheduled' && <>
      <input type="hidden" name="published_at" value={schedule} />
      <Popover open={open && !disabled} onOpenChange={setOpen}>
        <PopoverTrigger asChild><Button type="button" variant="outline" disabled={disabled} aria-label="انتخاب زمان انتشار شمسی" className="h-auto min-h-10 max-w-full whitespace-normal text-start"><CalendarDays className="size-4 shrink-0" />{schedule ? formatPublicationTime(schedule) : 'انتخاب تاریخ و ساعت انتشار'}</Button></PopoverTrigger>
        <PopoverContent dir="rtl" align="start" collisionPadding={8} aria-label="تقویم شمسی انتشار محتوا" className="flex max-h-[min(var(--radix-popover-content-available-height),calc(100dvh-1rem))] w-auto max-w-[calc(100vw-1rem)] flex-col overflow-y-auto overscroll-contain p-0">
          <div className="min-h-0 overflow-y-auto overscroll-contain touch-pan-y"><Calendar calendarSystem="persian" mode="single" selected={day} onSelect={setDay} defaultMonth={day} timeZone={zone} noonSafe weekStartsOn={6} showOutsideDays={false} disabled={{ before: new Date(now) }} /></div>
          <div className="sticky bottom-0 shrink-0 space-y-3 border-t bg-popover p-3">
            <p className="text-xs text-muted-foreground">تاریخ شمسی و ساعت به وقت تهران</p>
            <div className="grid grid-cols-2 gap-3">
              <label className="grid gap-1 text-xs">ساعت انتشار<select aria-label="ساعت انتشار" value={hour} onChange={event => setHour(event.target.value)} className="h-9 min-w-0 rounded-md border bg-background px-2"><option value="">انتخاب ساعت</option>{Array.from({ length: 24 }, (_, i) => String(i).padStart(2, '0')).map(value => <option key={value} value={value}>{toPersianNumber(value)}</option>)}</select></label>
              <label className="grid gap-1 text-xs">دقیقه انتشار<select aria-label="دقیقه انتشار" value={minute} onChange={event => setMinute(event.target.value)} className="h-9 min-w-0 rounded-md border bg-background px-2"><option value="">انتخاب دقیقه</option>{Array.from({ length: 60 }, (_, i) => String(i).padStart(2, '0')).map(value => <option key={value} value={value}>{toPersianNumber(value)}</option>)}</select></label>
            </div>
            <Button type="button" size="sm" disabled={!schedule} className="w-full" onClick={() => setOpen(false)}>تأیید زمان انتشار</Button>
          </div>
        </PopoverContent>
      </Popover>
      <p className="text-xs leading-6 text-muted-foreground">محتوا پس از ذخیره، از زمان انتخاب‌شده در سایت نمایش داده می‌شود. برای لغو انتشار خودکار، وضعیت را به پیش‌نویس یا بایگانی تغییر دهید.</p>
    </>}
    {mode === 'archived' && <p className="text-xs leading-6 text-muted-foreground">محتوا از بخش‌های عمومی خارج می‌شود؛ متن، فایل‌ها و تنظیمات سئو حفظ می‌شوند. برای بازگرداندن، وضعیت انتشار را تغییر دهید و ذخیره کنید.</p>}
  </div>;
}
