'use client';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { downloadReportAttachment, type ReportAttachment } from '@/lib/service-request-api';

export function ReportAttachments({ requestId, files = [] }: { requestId: string; files?: ReportAttachment[] }) {
  const [busy, setBusy] = useState<string | null>(null), [error, setError] = useState('');
  if (!files.length) return null;
  return <div className="mt-3 space-y-2"><p className="text-sm font-semibold">عکس‌ها و پیوست‌های گزارش</p><div className="flex flex-wrap gap-2">{files.map(file => <Button key={file.id} variant="outline" size="sm" disabled={busy !== null} className="h-auto max-w-full whitespace-normal break-all text-start" onClick={async () => {
    setBusy(file.id); setError('');
    try { await downloadReportAttachment(requestId, file); } catch (e) { setError(e instanceof Error ? e.message : 'دریافت پیوست انجام نشد.'); } finally { setBusy(null); }
  }}>{busy === file.id ? 'در حال دریافت…' : `دریافت ${file.original_name}`}</Button>)}</div>{error && <p role="alert" className="text-sm text-red-700">{error}</p>}</div>;
}
