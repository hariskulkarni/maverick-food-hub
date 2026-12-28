'use client';
/** Customer → rider contact without showing the rider's number. */
import { useEffect, useState } from 'react';
import { Loader2, Phone } from 'lucide-react';

export function CallRiderButton({ orderId }: { orderId: string }) {
  const url = `/api/telephony/call-rider/${orderId}`;
  const [available, setAvailable] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  useEffect(() => {
    fetch(url)
      .then((r) => r.json())
      .then((d) => setAvailable(d.available === true))
      .catch(() => setAvailable(false));
  }, [url]);

  async function call() {
    setBusy(true);
    setMsg(null);
    try {
      const r = await fetch(url, { method: 'POST' });
      const d = await r.json().catch(() => null);
      setMsg(d?.message ?? 'Could not start the call. Try again.');
    } catch {
      setMsg('Could not start the call. Check your connection.');
    } finally {
      setBusy(false);
    }
  }

  if (available === null) return null;
  if (!available) {
    return <p className="text-xs text-muted-foreground">To protect riders we do not share their phone number. Follow the order here, or use the help options for this order.</p>;
  }
  return (
    <div>
      <button type="button" onClick={call} disabled={busy} className="inline-flex h-11 sm:h-9 items-center gap-2 rounded-md border px-3 text-sm hover:bg-accent tap-press">
        {busy ? <Loader2 className="size-4 animate-spin" /> : <Phone className="size-4" />} Call rider
      </button>
      {msg && <p role="status" className="mt-2 text-xs text-muted-foreground">{msg}</p>}
    </div>
  );
}
