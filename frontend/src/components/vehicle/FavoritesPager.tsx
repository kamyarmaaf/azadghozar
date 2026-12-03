'use client';

import { Button } from '@/components/ui/button';
import { toPersianNumber } from '@/lib/utils';

export function FavoritesPager({ page, next, previous, disabled, onPage }: {
  page: number; next: boolean; previous: boolean; disabled: boolean; onPage: (page: number) => void;
}) {
  return <nav aria-label="صفحه‌بندی علاقه‌مندی‌ها" className="flex flex-wrap items-center justify-center gap-3 p-4 text-sm">
    <Button variant="outline" size="sm" disabled={disabled || !previous} onClick={() => onPage(page - 1)}>قبلی</Button>
    <span aria-live="polite">صفحه {toPersianNumber(page)}</span>
    <Button variant="outline" size="sm" disabled={disabled || !next} onClick={() => onPage(page + 1)}>بعدی</Button>
  </nav>;
}
