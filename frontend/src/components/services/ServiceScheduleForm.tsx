'use client';

import { useCallback, useMemo, useState, type FormEvent } from 'react';
import { useClock } from '@/hooks/use-clock';
import { CalendarDays } from 'lucide-react';
import { TZDate } from 'react-day-picker';
import { Button } from '@/components/ui/button';
import { Calendar } from '@/components/ui/calendar';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { toPersianNumber } from '@/lib/utils';

const timeZone = 'Asia/Tehran';
const dayFormat = new Intl.DateTimeFormat('fa-IR-u-ca-persian', { timeZone, dateStyle: 'medium' });
const dateTimeFormat = new Intl.DateTimeFormat('fa-IR-u-ca-persian', {
  timeZone,
  dateStyle: 'medium',
  timeStyle: 'short',
  hourCycle: 'h23',
});
const hours = Array.from({ length: 24 }, (_, value) => String(value).padStart(2, '0'));
const minutes = Array.from({ length: 60 }, (_, value) => String(value).padStart(2, '0'));
const timeSelectClass = 'h-9 min-w-0 rounded-md border border-input bg-background px-2 text-sm';

export function formatServiceSchedule(value: string) {
  return dateTimeFormat.format(new Date(value));
}

export function ServiceScheduleForm({ scheduledFor, disabled, onSave }: {
  scheduledFor: string | null;
  disabled: boolean;
  onSave: (value: string) => void;
}) {
  const now = useClock();
  const current = scheduledFor ? new TZDate(scheduledFor, timeZone) : undefined;
  const [day, setDay] = useState<Date | undefined>(current);
  const [hour, setHour] = useState(current ? hours[current.getHours()] : '');
  const [minute, setMinute] = useState(current ? minutes[current.getMinutes()] : '');
  const [open, setOpen] = useState(false);
  const [error, setError] = useState('');
  const schedule = useMemo(() => {
    const tehranDay = day ? new TZDate(day, timeZone) : undefined;
    return tehranDay && hour && minute
      ? new TZDate(tehranDay.getFullYear(), tehranDay.getMonth(), tehranDay.getDate(), Number(hour), Number(minute), timeZone)
      : undefined;
  }, [day, hour, minute]);

  const submit = useCallback((event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (disabled || !schedule) return;
    if (schedule.getTime() <= Date.now()) {
      setError('زمان نوبت باید در آینده باشد.');
      setOpen(true);
      return;
    }
    setError('');
    onSave(new Date(schedule.getTime()).toISOString());
  }, [disabled, schedule, onSave]);

  return (
    <form className="mb-2 flex flex-wrap items-center gap-2" onSubmit={submit}>
      <Popover open={open && !disabled} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <Button type="button" variant="outline" aria-label="انتخاب تاریخ و ساعت شمسی نوبت" disabled={disabled} className="min-w-44 justify-start">
            <CalendarDays className="size-4 text-muted-foreground" />
            {schedule ? formatServiceSchedule(schedule.toISOString()) : day ? dayFormat.format(day) : 'انتخاب تاریخ و ساعت'}
          </Button>
        </PopoverTrigger>
        <PopoverContent
          dir="rtl"
          sideOffset={8}
          collisionPadding={8}
          align="start"
          aria-label="تقویم شمسی نوبت کارشناس"
          className="flex max-h-[min(var(--radix-popover-content-available-height),calc(100dvh-1rem))] w-auto max-w-[calc(100vw-1rem)] flex-col overflow-y-auto overscroll-contain p-0"
        >
          <div className="min-h-0 overflow-y-auto overscroll-contain touch-pan-y">
            <Calendar
            calendarSystem="persian"
            mode="single"
            selected={day}
            onSelect={(value) => { setDay(value); setError(''); }}
            defaultMonth={day}
            timeZone={timeZone}
            noonSafe
            weekStartsOn={6}
            showOutsideDays={false}
            disabled={{ before: new Date(now) }}
            />
          </div>
          <div className="sticky bottom-0 shrink-0 space-y-3 border-t bg-popover px-3 py-3">
            <p className="text-xs text-muted-foreground">زمان نوبت به وقت تهران</p>
            <div className="grid grid-cols-2 gap-2">
              <label className="grid gap-1 text-xs">
                ساعت
                <select value={hour} onChange={(event) => { setHour(event.target.value); setError(''); }} className={timeSelectClass}>
                  <option value="">انتخاب ساعت</option>
                  {hours.map((value) => <option key={value} value={value}>{toPersianNumber(value)}</option>)}
                </select>
              </label>
              <label className="grid gap-1 text-xs">
                دقیقه
                <select value={minute} onChange={(event) => { setMinute(event.target.value); setError(''); }} className={timeSelectClass}>
                  <option value="">انتخاب دقیقه</option>
                  {minutes.map((value) => <option key={value} value={value}>{toPersianNumber(value)}</option>)}
                </select>
              </label>
            </div>
            <Button type="button" size="sm" className="w-full" disabled={!schedule} onClick={() => setOpen(false)}>تأیید تاریخ و ساعت</Button>
          </div>
        </PopoverContent>
      </Popover>
      <Button size="sm" type="submit" disabled={disabled || !schedule}>ثبت نوبت</Button>
      {scheduledFor && <p className="w-full text-xs">نوبت فعلی {formatServiceSchedule(scheduledFor)}</p>}
      {error && <p role="alert" className="w-full text-xs text-destructive">{error}</p>}
    </form>
  );
}
