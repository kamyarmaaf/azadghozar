'use client';

import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { MyAuctionsPanel } from '@/components/dashboard/MyAuctionsPanel';

export function BusinessAuctionsPanel() {
  const [view, setView] = useState<'business' | 'personal'>('business');
  return <div className="space-y-4" dir="rtl">
    <div role="group" aria-label="نوع سابقه مزایده" className="flex flex-wrap gap-2">
      <Button aria-pressed={view === 'business'} variant={view === 'business' ? 'default' : 'outline'} onClick={() => setView('business')}>مزایده‌های مجموعه</Button>
      <Button aria-pressed={view === 'personal'} variant={view === 'personal' ? 'default' : 'outline'} onClick={() => setView('personal')}>پیشنهادهای شخصی من</Button>
    </div>
    <MyAuctionsPanel side={view === 'business' ? 'selling' : 'buying'} scope={view} />
  </div>;
}
