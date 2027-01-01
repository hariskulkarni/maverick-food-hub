'use client';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';

const OTHER = 'Other';
const REASONS = ['The restaurant is too busy', 'An item is sold out', 'Equipment problem in the kitchen', 'The restaurant is closing early', 'The customer asked to cancel', OTHER];

/** Asks why before an accepted order is cancelled. The customer sees the reason on the order page. */
export function CancelOrderDialog({ code, onClose, onCancelOrder }: { code: string; onClose: () => void; onCancelOrder: (reason: string) => void }) {
  const [choice, setChoice] = useState('');
  const [other, setOther] = useState('');
  const reason = choice === OTHER ? other.trim() : choice;
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Cancel order {code}?</DialogTitle>
          <DialogDescription>This cannot be undone. If the customer has paid, they are refunded.</DialogDescription>
        </DialogHeader>
        <label className="block space-y-1.5 text-sm font-medium">
          <span>Reason (the customer sees it)</span>
          <select className="h-11 w-full rounded-md border bg-background px-2 text-sm" value={choice} onChange={(e) => setChoice(e.target.value)}>
            <option value="">Choose a reason</option>
            {REASONS.map((r) => <option key={r} value={r}>{r}</option>)}
          </select>
        </label>
        {choice === OTHER && (
          <textarea
            aria-label="Write the reason"
            placeholder="Write the reason"
            maxLength={200}
            className="min-h-20 w-full rounded-md border bg-background p-2 text-sm"
            value={other}
            onChange={(e) => setOther(e.target.value)}
          />
        )}
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Keep order</Button>
          <Button variant="destructive" disabled={!reason} onClick={() => onCancelOrder(reason)}>Cancel order</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
