'use client';
/**
 * Loud banner for SOS alerts nobody has acknowledged. Polls every 15 seconds
 * and beeps on every poll until each alert is acknowledged or closed.
 */
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Siren } from 'lucide-react';

const POLL_MS = 15_000;

function beep() {
  try {
    const ctx = new AudioContext();
    const osc = ctx.createOscillator();
    osc.frequency.value = 880;
    osc.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.6);
    osc.onended = () => void ctx.close();
  } catch {
    /* no audio: the banner still shows */
  }
}

export function SosWatch() {
  const [open, setOpen] = useState(0);
  const [offline, setOffline] = useState(false);

  useEffect(() => {
    let live = true;
    async function check() {
      try {
        const r = await fetch('/api/platform/rider-sos?status=ACTIVE', { cache: 'no-store' });
        if (!r.ok) throw new Error(String(r.status));
        const { alerts } = (await r.json()) as { alerts: { delivery: { acknowledgedAt: string | null } }[] };
        const n = alerts.filter((a) => !a.delivery.acknowledgedAt).length;
        if (!live) return;
        setOffline(false);
        setOpen(n);
        if (n > 0) beep();
      } catch {
        if (live) setOffline(true);
      }
    }
    void check();
    const id = window.setInterval(check, POLL_MS);
    return () => {
      live = false;
      window.clearInterval(id);
    };
  }, []);

  if (open === 0 && !offline) return null;
  return (
    <div role="alert" className="m-4 rounded-lg bg-destructive px-4 py-3 text-sm font-semibold text-destructive-foreground flex items-center gap-2">
      <Siren className="size-5 shrink-0" />
      {open > 0 ? (
        <Link href="/platform/rider-sos" className="underline">
          {open} rider SOS alert{open === 1 ? '' : 's'} not acknowledged. Open now.
        </Link>
      ) : (
        'Cannot check for SOS alerts right now. Reload this page.'
      )}
    </div>
  );
}
