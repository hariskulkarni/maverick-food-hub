'use client';
import { useEffect, useRef, useState } from 'react';
import { Check, Copy, MessageCircle, MessageSquareText, QrCode } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { exactMoney } from '@/lib/checkout-helpers';
import { MAX_SENDS, SEND_GAP_MS, payByTime, type PhoneOrderChannel, type PhoneOrderRow } from '@/lib/phone-order';
import { clock, msLeft, useNow } from './countdown';
import { digitGroups } from './draft';
import { Note } from './parts';
import { useStaff } from './staff';

const ASK: Record<PhoneOrderChannel, { title: string; body: string }> = {
  WHATSAPP: { title: 'Press send in WhatsApp', body: 'WhatsApp opened with the message ready. It goes out only when you press send there.' },
  SMS: { title: 'Press send in your messages', body: 'The text is ready in your messages app. It goes out only when you press send there.' },
  COPY: { title: 'Link copied', body: 'Paste it into a message to the customer and send it.' },
};

/** Every way to get the payment link to the customer. Opening an app is not counted as sent until staff say so. */
export function SendPanel({ row, skew, onRow }: { row: PhoneOrderRow; skew: number; onRow: (r: PhoneOrderRow) => void }) {
  const { call } = useStaff();
  const [asking, setAsking] = useState<PhoneOrderChannel | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [qr, setQr] = useState(false);
  const askRef = useRef<HTMLDivElement>(null);
  const now = useNow(skew);

  useEffect(() => { if (asking) askRef.current?.focus(); }, [asking]);

  const wait = row.lastSentAt ? Math.max(0, Date.parse(row.lastSentAt) + SEND_GAP_MS - now) : 0;
  const used = row.sendCount >= MAX_SENDS;

  async function post(path: 'sent' | 'send', channel: PhoneOrderChannel) {
    setBusy(true);
    setError(null);
    const r = await call<{ phoneOrder: PhoneOrderRow }>(`/api/admin/phone-orders/${row.id}/${path}`, { body: { channel } });
    setBusy(false);
    if (!r.ok) return setError(r.error);
    setAsking(null);
    onRow(r.data.phoneOrder);
    toast.success(path === 'send' ? 'Message sent. Ask the customer if it has arrived.' : 'Marked as sent. Ask the customer if it has arrived.');
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(row.link);
      setAsking('COPY');
    } catch {
      setError('Your browser did not allow copying. Open “See the message” below and copy it from there.');
    }
  }

  // Only our own sending has a limit; staff can always send from their own phone.
  const auto = used ? [] : (['whatsapp', 'sms'] as const).filter((c) => row.canAutoSend[c]);
  /** The text already went out, or just failed: then the staff phone is the next thing to try. */
  const ownFirst = row.text === 'SENT' || row.text === 'FAILED';
  const autoButtons = auto.map((c) => (
    <Button key={c} type="button" variant={ownFirst ? 'outline' : 'default'} className="h-14 w-full text-base" disabled={busy || wait > 0} onClick={() => post('send', c === 'sms' ? 'SMS' : 'WHATSAPP')}>
      {c === 'sms' ? <MessageSquareText aria-hidden /> : <MessageCircle aria-hidden />} {row.text === 'SENT' && c === 'sms' ? 'Send the text again' : `Send ${c === 'sms' ? 'the text message' : 'the WhatsApp message'} for me`}{wait > 0 && ` (in ${clock(wait)})`}
    </Button>
  ));
  return (
    <div className="space-y-4">
      <p className="text-sm">
        To <b className="tabular-nums">{digitGroups(row.phone)}</b>, {exactMoney(row.total)}. The link works until {payByTime(new Date(row.expiresAt))}
        {msLeft(row.expiresAt, now) > 0 && <> (<span className="tabular-nums">{clock(msLeft(row.expiresAt, now))}</span> left)</>}.
      </p>

      {row.text === 'SENT' && <Note>Text sent to <b className="tabular-nums">{digitGroups(row.phone)}</b>. Ask the customer if it has arrived.</Note>}
      {row.text === 'FAILED' && row.sendCount > 0 && <Note tone="warn"><b>The text was not sent</b>, but the link went out another way. Ask the customer if it has arrived.</Note>}
      {row.text === 'FAILED' && row.sendCount === 0 && <Note tone="bad" role="alert"><b>The text was not sent.</b> The order is saved. Send the link from your own phone now.</Note>}
      {row.text === 'ENDED' && <Note tone="warn">The link in the text we sent no longer works. Send the customer the link again.</Note>}
      {row.text === null && row.sendCount > 0 && <Note>The link was sent{row.sendCount > 1 ? ` ${row.sendCount} times` : ''}. Ask the customer if it has arrived.</Note>}

      {!ownFirst && autoButtons}
      <Button asChild variant={auto.length && !ownFirst ? 'outline' : 'default'} className="h-14 w-full text-base">
        <a href={row.whatsappUrl} target="_blank" rel="noopener noreferrer" onClick={() => setAsking('WHATSAPP')}><MessageCircle aria-hidden /> Send on WhatsApp</a>
      </Button>
      <div className="grid grid-cols-2 gap-2">
        <Button asChild variant="outline" className="h-12">
          <a href={row.smsUrl} onClick={() => setAsking('SMS')}><MessageSquareText aria-hidden /> Text message</a>
        </Button>
        <Button type="button" variant="outline" className="h-12" onClick={copy}><Copy aria-hidden /> Copy link</Button>
      </div>
      {ownFirst && autoButtons}

      {asking && (
        <div ref={askRef} tabIndex={-1} role="group" aria-labelledby="po-ask" className="rounded-xl border-2 border-primary/50 bg-primary/5 p-4 focus:outline-none">
          <p id="po-ask" className="font-semibold">{ASK[asking].title}</p>
          <p className="mt-1 text-sm">{ASK[asking].body}</p>
          <div className="mt-3 flex flex-wrap gap-2">
            <Button type="button" className="h-11" disabled={busy} onClick={() => post('sent', asking)}><Check aria-hidden /> Yes, I sent it</Button>
            <Button type="button" variant="outline" className="h-11" onClick={() => setAsking(null)}>Not sent</Button>
          </div>
        </div>
      )}
      {error && <Note tone="bad" role="alert">{error}</Note>}

      <Qr link={row.link} open={qr} onToggle={() => setQr(!qr)} />
      <details className="rounded-xl border bg-card px-4 text-sm">
        <summary className="flex min-h-11 cursor-pointer items-center font-medium">See the message</summary>
        <p className="select-all break-words pb-4 text-muted-foreground">{row.message}</p>
      </details>
    </div>
  );
}

/** Drawn on this device: unlike QrCard it has no online fallback, which would give the payment link to another company. */
function Qr({ link, open, onToggle }: { link: string; open: boolean; onToggle: () => void }) {
  const [svg, setSvg] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!open) return;
    let gone = false;
    setFailed(false);
    import('qrcode')
      .then((m) => m.toString(link, { type: 'svg', margin: 1 }))
      .then((s) => { if (!gone) setSvg(s); })
      .catch(() => { if (!gone) setFailed(true); });
    return () => { gone = true; };
  }, [link, open]);

  return (
    <div>
      <Button type="button" variant="ghost" className="h-11 w-full" aria-expanded={open} onClick={onToggle}><QrCode aria-hidden /> {open ? 'Hide QR code' : 'Show QR code'}</Button>
      {open && (failed
        ? <Note tone="warn" role="alert">The code could not be drawn. Copy the link instead.</Note>
        : (
          <div className="mt-2 text-center">
            {svg
              ? <div role="img" aria-label="QR code with the payment link" className="mx-auto size-56 rounded-xl border bg-white p-2" dangerouslySetInnerHTML={{ __html: svg }} />
              : <div className="mx-auto size-56 rounded-xl border bg-muted" />}
            <p className="mt-2 text-sm text-muted-foreground">The customer points their phone camera at it.</p>
          </div>
        ))}
    </div>
  );
}
