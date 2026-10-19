export function tehranClock(now = new Date()) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Tehran', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', hourCycle: 'h23',
  }).formatToParts(now);
  const value = (type: string) => Number(parts.find((part) => part.type === type)?.value);
  return { gy: value('year'), gm: value('month'), gd: value('day'), hour: value('hour') };
}

export function visitSlotISO(gy: number, gm: number, gd: number, hour: number) {
  const pad = (value: number) => String(value).padStart(2, '0');
  return new Date(gy + '-' + pad(gm) + '-' + pad(gd) + 'T' + pad(hour) + ':00:00+03:30').toISOString();
}
