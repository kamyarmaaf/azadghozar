import { useRef, useState, type FormEvent } from 'react';
import { Gavel, Minus, Plus } from 'lucide-react';
import { auctionMoney, submitAuctionBid, type AuctionDetail } from '@/lib/auction-api';
import { normalizeAuthDigits } from '@/lib/auth-input';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { useAuth } from '@/stores/auth';
import { useNavigation } from '@/stores/navigation';

const MAX_AMOUNT = BigInt('1000000000000000000');

export function AuctionBidForm({ auction, refresh }: { auction: AuctionDetail; refresh: () => void }) {
  const user = useAuth((state) => state.currentUser);
  const navigateTo = useNavigation((state) => state.navigateTo);
  const [amount, setAmount] = useState('');
  const [accepted, setAccepted] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState('');
  const request = useRef<{ amount: string; id: string } | null>(null);
  const submitting = useRef(false);
  const minimum = BigInt(auction.minimum_bid);
  const open = auction.status === 'active' && minimum <= MAX_AMOUNT;

  function step(direction: bigint) {
    const current = BigInt(amount || auction.minimum_bid);
    const next = current + direction * BigInt(auction.min_increment);
    setAmount(String(next < minimum ? minimum : next > MAX_AMOUNT ? MAX_AMOUNT : next));
  }

  function review(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!open || submitting.current) return;
    const value = BigInt(amount || '0');
    // A successful offer may raise the minimum before its response reaches us.
    // Reuse its key to recover the result; the API still validates new offers.
    const retrying = request.current?.amount === value.toString();
    if ((!retrying && value < minimum) || value > MAX_AMOUNT) {
      setMessage('مبلغ معتبر وارد کنید. حداقل پیشنهاد ' + auctionMoney(auction.minimum_bid) + ' است.');
      return;
    }
    if (!accepted) {
      setMessage('شرایط ثبت پیشنهاد را تأیید کنید.');
      return;
    }
    setMessage('');
    setConfirm(true);
  }

  async function send() {
    if (submitting.current) return;
    submitting.current = true;
    setPending(true);
    try {
      const normalized = BigInt(amount).toString();
      if (request.current?.amount !== normalized) request.current = { amount: normalized, id: crypto.randomUUID() };
      await submitAuctionBid(auction.id, normalized, request.current.id);
      request.current = null;
      setAmount('');
      setAccepted(false);
      setMessage('پیشنهاد شما ثبت شد.');
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'ثبت پیشنهاد انجام نشد.');
    } finally {
      submitting.current = false;
      setPending(false);
      refresh();
    }
  }

  return (
    <>
      {open && (user ? (
        <form onSubmit={review} className="mt-4 space-y-3 border-t border-white/20 pt-4">
          <label htmlFor="auction-amount" className="block text-sm font-bold">مبلغ پیشنهادی شما به تومان</label>
          <div className="flex gap-2">
            <Input id="auction-amount" dir="ltr" inputMode="numeric" value={amount} placeholder={auction.minimum_bid}
              onChange={(event) => {
                const value = normalizeAuthDigits(event.target.value).replace(/[٬,\s]/g, '');
                if (/^[0-9]{0,19}$/.test(value)) setAmount(value);
              }}
              className="min-w-0 flex-1 bg-white text-brand" disabled={pending} />
            <Button type="button" variant="secondary" size="icon" disabled={pending} onClick={() => step(BigInt(-1))} aria-label="کاهش مبلغ"><Minus /></Button>
            <Button type="button" variant="secondary" size="icon" disabled={pending} onClick={() => step(BigInt(1))} aria-label="افزایش مبلغ"><Plus /></Button>
          </div>
          <p className="text-xs text-white/85">حداقل پیشنهاد {auctionMoney(auction.minimum_bid)}</p>
          {BigInt(auction.deposit_amount) > BigInt(0) && <p className="text-xs leading-5 text-white/85">
            ودیعهٔ {auctionMoney(auction.deposit_amount)} با اولین پیشنهاد تا پایان یا لغو مزایده مسدود می‌شود.
            <button type="button" className="ms-2 underline" onClick={() => navigateTo('wallet')}>کیف پول</button>
          </p>}
          <label className="flex items-start gap-2 text-xs leading-5">
            <input type="checkbox" checked={accepted} disabled={pending} onChange={(event) => setAccepted(event.target.checked)} />
            <span>مبلغ پیشنهادی‌ام را پس از تأیید نهایی ثبت می‌کنم و می‌دانم که ثبت پیشنهاد به‌معنای خرید قطعی نیست.</span>
          </label>
          <Button type="submit" disabled={pending} className="w-full bg-[#E6BE79] text-[#183B56] hover:bg-[#F4D497]">
            <Gavel aria-hidden="true" />{pending ? 'در حال ثبت…' : 'ثبت پیشنهاد'}
          </Button>
        </form>
      ) : (
        <Button type="button" className="mt-4 w-full bg-[#E6BE79] text-[#183B56] hover:bg-[#F4D497]"
          onClick={() => navigateTo('login', { auctionId: auction.id })}>ورود برای ثبت پیشنهاد</Button>
      ))}
      {message && <p role="status" className="mt-3 rounded-lg bg-white/10 p-3 text-sm">{message}</p>}
      <AlertDialog open={confirm} onOpenChange={setConfirm}>
        <AlertDialogContent dir="rtl">
          <AlertDialogHeader>
            <AlertDialogTitle>تأیید مبلغ پیشنهادی</AlertDialogTitle>
            <AlertDialogDescription>پیشنهاد {auctionMoney(amount || '0')} برای {auction.title} ثبت شود؟</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>بازگشت</AlertDialogCancel>
            <AlertDialogAction onClick={() => void send()}>تأیید و ثبت پیشنهاد</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
