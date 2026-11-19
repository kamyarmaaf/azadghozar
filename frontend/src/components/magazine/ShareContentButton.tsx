'use client';

import { Share2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { toast } from '@/hooks/use-toast';

export function ShareContentButton({ title, copiedMessage }: { title: string; copiedMessage: string }) {
  async function share() {
    const url = window.location.href;
    try {
      if (navigator.share) {
        await navigator.share({ title, url });
      } else {
        await navigator.clipboard.writeText(url);
        toast({ title: copiedMessage });
      }
    } catch (error) {
      if (error instanceof Error && error.name === 'AbortError') return;
      toast({ title: 'اشتراک‌گذاری انجام نشد.', variant: 'destructive' });
    }
  }

  return (
    <Button variant="outline" size="sm" onClick={() => void share()}>
      <Share2 className="size-4" />
      اشتراک‌گذاری
    </Button>
  );
}
