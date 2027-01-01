'use client';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Siren } from 'lucide-react';

/** Red bar on every admin page while a dedicated rider has an active SOS. */
export function SosBanner() {
  const [active, setActive] = useState(0);
  useEffect(() => {
    async function check() {
      try {
        const r = await fetch('/api/admin/rider-safety', { cache: 'no-store' });
        if (!r.ok) return;
        const { sosAlerts } = (await r.json()) as { sosAlerts: { status: string }[] };
        setActive(sosAlerts.filter((a) => a.status === 'ACTIVE').length);
      } catch { /* offline: the next check tries again */ }
    }
    void check();
    const t = setInterval(check, 20_000);
    return () => clearInterval(t);
  }, []);
  if (active === 0) return null;
  return (
    <Link href="/admin/safety" role="alert" className="flex min-h-11 items-center justify-center gap-2 bg-destructive px-4 py-2 text-center text-sm font-semibold text-destructive-foreground">
      <Siren className="size-4 shrink-0" aria-hidden /> A rider needs help: active SOS. Open Rider Safety.
    </Link>
  );
}
