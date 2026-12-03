'use client';

import { useState } from 'react';
import { TZDate } from 'react-day-picker';
import { CalendarDays } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Calendar } from '@/components/ui/calendar';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { toPersianNumber } from '@/lib/utils';

const zone = 'Asia/Tehran';
const formatter = new Intl.DateTimeFormat('fa-IR-u-ca-persian', { timeZone: zone, dateStyle: 'medium', timeStyle: 'short', hourCycle: 'h23' });
export const auctionSchedule = (value: string) => formatter.format(new Date(value));
const pad = (value: number) => String(value).padStart(2, '0');

export function AuctionDateTimeField({ label, value, disabled, onChange }: { label: string; value: string; disabled: boolean; onChange: (value: string) => void }) {
  const initial = value ? new TZDate(value, zone) : undefined;
  const [day, setDay] = useState<Date | undefined>(initial);
  const [hour, setHour] = useState(initial ? pad(initial.getHours()) : '');
  const [minute, setMinute] = useState(initial ? pad(initial.getMinutes()) : '');
  const [open, setOpen] = useState(false);
  function update(nextDay: Date | undefined, nextHour: string, nextMinute: string) {
    setDay(nextDay); setHour(nextHour); setMinute(nextMinute);
    if (!nextDay || !nextHour || !nextMinute) { onChange(''); return; }
    const date = new TZDate(nextDay, zone);
    const combined = new TZDate(date.getFullYear(), date.getMonth(), date.getDate(), Number(nextHour), Number(nextMinute), zone);
    onChange(new Date(combined.getTime()).toISOString());
  }
  return <div className="min-w-0 space-y-2"><p className="text-sm font-medium">{label}</p>
    <Popover open={open && !disabled} onOpenChange={setOpen}><PopoverTrigger asChild><Button type="button" variant="outline" disabled={disabled} aria-label={`انتخاب ${label}`} className="h-auto min-h-10 w-full justify-start whitespace-normal text-start text-xs"><CalendarDays className="size-4 shrink-0" />{value ? auctionSchedule(value) : 'انتخاب تاریخ و ساعت شمسی'}</Button></PopoverTrigger>
      <PopoverContent dir="rtl" aria-label={`تقویم ${label}`} align="start" collisionPadding={8} className="flex max-h-[min(var(--radix-popover-content-available-height),calc(100dvh-1rem))] w-auto max-w-[calc(100vw-1rem)] flex-col overflow-y-auto overscroll-contain p-0">
        <div className="min-h-0 overflow-y-auto overscroll-contain touch-pan-y"><Calendar calendarSystem="persian" mode="single" selected={day} defaultMonth={day} onSelect={next => update(next, hour, minute)} timeZone={zone} noonSafe weekStartsOn={6} showOutsideDays={false} disabled={{ before: new Date() }} /></div>
        <div className="sticky bottom-0 shrink-0 space-y-3 border-t bg-popover p-3"><p className="text-xs text-muted-foreground">زمان به وقت تهران</p><div className="grid grid-cols-2 gap-3">
          <label className="grid gap-1 text-xs">ساعت<select aria-label={`${label}؛ ساعت`} className="h-9 min-w-0 rounded-lg border bg-background px-2" value={hour} onChange={event => update(day, event.target.value, minute)}><option value="">انتخاب ساعت</option>{Array.from({ length: 24 }, (_, index) => <option key={index} value={pad(index)}>{toPersianNumber(pad(index))}</option>)}</select></label>
          <label className="grid gap-1 text-xs">دقیقه<select aria-label={`${label}؛ دقیقه`} className="h-9 min-w-0 rounded-lg border bg-background px-2" value={minute} onChange={event => update(day, hour, event.target.value)}><option value="">انتخاب دقیقه</option>{Array.from({ length: 60 }, (_, index) => <option key={index} value={pad(index)}>{toPersianNumber(pad(index))}</option>)}</select></label>
        </div><Button type="button" size="sm" className="w-full" disabled={!day || !hour || !minute} onClick={() => setOpen(false)}>تأیید تاریخ و ساعت</Button></div>
      </PopoverContent>
    </Popover>
  </div>;
}
