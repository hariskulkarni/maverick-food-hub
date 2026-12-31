'use client';

/** "Order again": replaces the cart with a past order at today's prices, then opens the cart. */

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { RotateCcw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useCart } from '../cart-context';
import type { ReorderLine } from '@/server/reorder';

export function ReorderButton({ orderId, className }: { orderId: string; className?: string }) {
  const router = useRouter();
  const { add, clear } = useCart();
  const [busy, setBusy] = useState(false);

  async function onClick() {
    setBusy(true);
    try {
      const r = await fetch(`/api/customer/reorder/${orderId}`, { method: 'POST' });
      if (!r.ok) return void toast.error('Could not load this order');
      const { lines, skipped }: { lines: ReorderLine[]; skipped: string[] } = await r.json();
      const left = `${skipped.join(', ')}: not available as before. Choose again from the menu.`;
      if (!lines.length) return void toast.error('Nothing added to the cart', { description: skipped.length ? left : undefined });
      clear();
      for (const { quantity, ...line } of lines) add({ ...line, id: line.refId }, quantity);
      if (skipped.length) toast.warning('Some dishes were not added', { description: left, duration: 10_000 });
      else toast.success('Added to cart');
      router.push('/cart');
    } catch {
      toast.error('Something went wrong');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Button onClick={onClick} disabled={busy} variant="outline" className={className}>
      <RotateCcw className="size-4" />
      {busy ? 'Loading…' : 'Order again'}
    </Button>
  );
}
