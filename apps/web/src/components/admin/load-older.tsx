'use client';
import { useTransition } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { Button } from '@/components/ui/button';

/** Button under a list that is cut off: loads the next `step` rows (see `takeParam`). */
export function LoadOlder({ shown, total, step }: { shown: number; total: number; step: number }) {
  const router = useRouter();
  const path = usePathname();
  const params = useSearchParams();
  const [busy, start] = useTransition();
  if (shown >= total || shown >= 5000) return null;
  return (
    <div className="text-center">
      <Button
        variant="outline"
        disabled={busy}
        onClick={() => start(() => {
          const sp = new URLSearchParams(params.toString());
          sp.set('take', String(shown + step));
          router.replace(`${path}?${sp}`, { scroll: false });
        })}
      >
        {busy ? 'Loading…' : 'Load older'}
      </Button>
    </div>
  );
}
