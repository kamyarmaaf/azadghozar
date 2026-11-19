'use client';

import { AuctionReputation } from '@/components/dashboard/AuctionReputation';
import { useNavigation } from '@/stores/navigation';

export function AuctionProfilePage() {
  const { pageData, navigateTo } = useNavigation();
  const userId = String(pageData?.userId ?? '');
  return (
    <div className="mx-auto max-w-2xl space-y-4 p-5">
      <button type="button" onClick={() => navigateTo('auction')} className="text-sm font-semibold underline">بازگشت به مزایده‌ها</button>
      <AuctionReputation key={userId} userId={userId} />
    </div>
  );
}
