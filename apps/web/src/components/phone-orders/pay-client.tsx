'use client';
import imageLoader from '@/lib/image-loader';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { AlertCircle, CheckCircle2, Clock, Loader2, Phone, PhoneCall, ShieldCheck, WifiOff } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { brand } from '@/lib/brand';
import { exactMoney } from '@/lib/checkout-helpers';
import { launchPayment, type PaymentSessionLike } from '@/lib/launch-payment';
import type { PayState, PayView } from '@/lib/phone-order';
import { fmtDate, isTestCode } from '@/lib/utils';
import { call } from './api';
import { clock, msLeft, useNow } from './countdown';
import { whenText } from './draft';
import { Note } from './parts';
import { pollDelay, screenFor, takeToken, type Local } from './pay-state';
import { TestBadge, TestOrderNote } from '@/components/test-mode';

const CLOSED: Partial<Record<PayState, { title: string; body: string }>> = {
  EXPIRED: { title: 'This payment link has expired', body: 'Nothing was cooked and you do not have to pay. Call the restaurant if you still want the order.' },
  CANCELLED: { title: 'This order was cancelled', body: 'You do not have to pay.' },
  NOT_MINE: { title: 'Thank you for telling us', body: 'The order is closed. You do not have to do anything else.' },
  UNAVAILABLE: { title: 'This order cannot be paid right now', body: 'Please call the restaurant.' },
};

const RETURN_WAIT_MS = 8_000;

export function PayClient() {
  const [token, setToken] = useState<string | null | undefined>(undefined);
  const [view, setView] = useState<PayView | null>(null);
  const [skew, setSkew] = useState(0);
  const [wrongLink, setWrongLink] = useState(false);
  const [offline, setOffline] = useState<string | null>(null);
  const [local, setLocal] = useState<Local>('idle');
  const [notice, setNotice] = useState<{ tone: 'bad' | 'warn'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [askNotMine, setAskNotMine] = useState(false);
  const inFlight = useRef(false);
  const seen = useRef<PayView | null>(null);
  const since = useRef(Date.now());
  const returnedAt = useRef(0);
  const asked = useRef(0);

  useEffect(() => {
    const t = takeToken();
    setToken(t);
    if (!t) setWrongLink(true);
  }, []);

  const look = useCallback(async () => {
    if (!token) return;
    const turn = ++asked.current;
    const r = await call<PayView>('/api/pay/view', { body: { t: token } });
    if (turn !== asked.current) return;
    if (!r.ok) {
      if (r.status === 404) setWrongLink(true);
      else setOffline(r.error);
      return;
    }
    const before = seen.current;
    seen.current = r.data;
    // The restaurant can change an unpaid order while this page is open: never let the amount change silently.
    if (r.data.state === 'OPEN' && before && before.code !== r.data.code) {
      setNotice({ tone: 'warn', text: `The restaurant changed your order. The total is now ${exactMoney(r.data.total)}. Please check it before you pay.` });
    }
    // Still nothing started a while after the payment window closed: they did not pay, so let them try again.
    if (r.data.state === 'OPEN' && Date.now() - returnedAt.current > RETURN_WAIT_MS) setLocal((l) => (l === 'returned' ? 'declined' : l));
    setView(r.data);
    setSkew(r.skew);
    setOffline(null);
  }, [token]);

  useEffect(() => { void look(); }, [look]);

  const screen = view && screenFor(view, local);
  useEffect(() => { since.current = Date.now(); }, [screen]);
  // Ask again after every answer (or failed try), but not while the page is hidden or the payment window is open.
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (wrongLink || !token) return;
    const wait = offline ? 5_000 : view ? pollDelay(view, local, Date.now() - since.current) : null;
    if (wait === null) return;
    const id = setTimeout(async () => {
      if (document.visibilityState === 'visible' && !inFlight.current) await look();
      setTick((n) => n + 1);
    }, wait);
    return () => clearTimeout(id);
  }, [view, offline, local, tick, wrongLink, token, look]);

  useEffect(() => {
    const back = (e: Event) => {
      if (document.visibilityState !== 'visible') return;
      // Back from a bank page can restore this page with the button still busy.
      if ((e as PageTransitionEvent).persisted) { inFlight.current = false; setBusy(false); }
      if (!inFlight.current) void look();
    };
    document.addEventListener('visibilitychange', back);
    window.addEventListener('pageshow', back);
    window.addEventListener('online', back);
    return () => {
      document.removeEventListener('visibilitychange', back);
      window.removeEventListener('pageshow', back);
      window.removeEventListener('online', back);
    };
  }, [look]);

  // Tell the restaurant somebody is looking. Link previews never have a visible page.
  const isOpen = view?.state === 'OPEN';
  useEffect(() => {
    if (!isOpen || !token) return;
    let told = false;
    const tell = () => {
      if (told || document.visibilityState !== 'visible') return;
      told = true;
      void call('/api/pay/opened', { body: { t: token } });
    };
    const id = setTimeout(tell, 1000);
    document.addEventListener('visibilitychange', tell);
    return () => { clearTimeout(id); document.removeEventListener('visibilitychange', tell); };
  }, [isOpen, token]);

  async function pay() {
    if (inFlight.current || !token || !view) return;
    inFlight.current = true;
    setBusy(true);
    setNotice(null);
    let leaving = false;
    try {
      const r = await call<{ payment: PaymentSessionLike }>('/api/pay/start', { body: { t: token } });
      if (!r.ok) {
        setNotice({ tone: 'bad', text: r.error });
        return;
      }
      if (r.data.payment.amount != null && Math.abs(r.data.payment.amount - view.total) > 0.005) {
        setNotice({ tone: 'warn', text: 'The restaurant changed your order. Please check it before you pay.' });
        return;
      }
      const next = await launchPayment('', r.data.payment, { merchantName: view.restaurant.name, payToken: token });
      if (next.kind === 'redirected') { leaving = true; return; }
      const tone = next.notice?.tone;
      returnedAt.current = Date.now();
      setLocal(tone === 'info' ? 'declined' : tone === 'error' ? 'window_failed' : 'returned');
      if (next.notice && tone !== 'success') {
        setNotice({ tone: 'bad', text: tone === 'error' ? 'The payment window did not open. No money was taken. Check your connection and try again.' : next.notice.text });
      }
    } catch {
      setNotice({ tone: 'bad', text: 'The payment window did not open. Please try again.' });
    } finally {
      if (!leaving) {
        inFlight.current = false;
        setBusy(false);
        void look();
      }
    }
  }

  async function notMine() {
    setBusy(true);
    const r = await call('/api/pay/not-mine', { body: { t: token } });
    setBusy(false);
    if (!r.ok) return setNotice({ tone: 'bad', text: r.error });
    setAskNotMine(false);
    void look();
  }

  if (wrongLink) {
    return <Shell><Message icon={<AlertCircle className="size-8" aria-hidden />} title="This link does not work" body="Open the newest message from the restaurant and tap the whole link. If it still does not work, call the restaurant." /></Shell>;
  }
  if (!view || !screen) {
    return (
      <Shell>
        {offline
          ? <Message icon={<WifiOff className="size-8" aria-hidden />} title="Your order did not load" body={offline}><Button className="h-12 w-full" onClick={() => void look()}>Try again</Button></Message>
          : <p role="status" className="flex items-center justify-center gap-2 py-24 text-muted-foreground"><Loader2 className="size-5 animate-spin motion-reduce:animate-none" aria-hidden /> Opening your order…</p>}
      </Shell>
    );
  }

  const callButton = (variant: 'outline' | 'default') => view.restaurant.phone && (
    <Button asChild variant={variant} className="h-12 w-full text-base"><a href={`tel:${view.restaurant.phone}`}><Phone aria-hidden /> Call the restaurant</a></Button>
  );
  const closed = CLOSED[view.state];

  return (
    <Shell>
      <header className="flex items-center gap-3">
        {view.restaurant.logoUrl && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={imageLoader({ src: view.restaurant.logoUrl, width: 256 })} alt="" width={56} height={56} referrerPolicy="no-referrer" className="size-14 shrink-0 rounded-xl border bg-white object-cover" />
        )}
        <div className="min-w-0">
          <h1 className="break-words text-xl font-bold leading-tight" translate="no">{view.restaurant.name}</h1>
          <p className="flex items-center gap-1.5 text-sm text-muted-foreground"><PhoneCall className="size-4 shrink-0" aria-hidden /> You ordered this by phone</p>
        </div>
      </header>

      {isTestCode(view.code) && <TestOrderNote />}
      {offline && <Note tone="warn" role="status" className="flex items-center gap-2"><WifiOff className="size-5 shrink-0" aria-hidden /> {offline}</Note>}

      <div aria-live="polite" className="space-y-4">
        {screen === 'receipt' && <Receipt view={view} />}
        {screen === 'confirming' && (
          <Message icon={<Loader2 className="size-8 animate-spin motion-reduce:animate-none" aria-hidden />} title="Checking your payment" body="This usually takes a few seconds. If money has left your account, please do not pay again. This page updates by itself.">
            {view.state === 'OPEN' && <Button variant="outline" className="h-12 w-full" disabled={busy} onClick={() => setLocal('declined')}>I have not paid yet</Button>}
          </Message>
        )}
        {screen === 'closed' && closed && (
          <Message icon={<Clock className="size-8" aria-hidden />} title={closed.title} body={view.message ?? closed.body}>
            {view.state !== 'NOT_MINE' && callButton('default')}
          </Message>
        )}
        {screen === 'updated' && (
          <Message icon={<AlertCircle className="size-8" aria-hidden />} title="Your order is being changed" body={view.message ?? 'The restaurant is changing your order. The new total appears here in a moment.'}>{callButton('outline')}</Message>
        )}
        {notice && screen === 'pay' && <Note tone={notice.tone} role="alert">{notice.text}</Note>}
      </div>

      {(screen === 'pay' || screen === 'confirming' || screen === 'receipt') && <Order view={view} />}

      {screen === 'pay' && (
        <>
          <TimeLeft expiresAt={view.expiresAt} skew={skew} />
          <div className="space-y-3">
            <Button className="h-16 w-full text-lg font-bold" disabled={busy} onClick={() => void pay()}>
              {busy ? <><Loader2 className="animate-spin motion-reduce:animate-none" aria-hidden /> Opening payment…</> : local === 'idle' ? `Pay ${exactMoney(view.total)}` : `Try again: pay ${exactMoney(view.total)}`}
            </Button>
            {view.methods.length > 0 && <p className="text-center text-sm text-muted-foreground">{view.methods.join(', ')}</p>}
            {!isTestCode(view.code) && <p className="text-center text-sm">The restaurant starts cooking after you pay.</p>}
          </div>
          <Note className="flex items-start gap-3"><ShieldCheck className="mt-0.5 size-5 shrink-0 text-success" aria-hidden /><span><b>We never ask for your PIN or OTP</b> by phone or message. Type them only in your own bank or UPI app.</span></Note>
          {callButton('outline')}
          {askNotMine ? (
            <div role="group" aria-labelledby="not-mine" className="rounded-xl border p-4">
              <p id="not-mine" className="font-semibold">Did you not order this?</p>
              <p className="mt-1 text-sm">We will close the order and tell the restaurant. You will not be charged.</p>
              <div className="mt-3 flex flex-wrap gap-2">
                <Button variant="destructive" className="h-11" disabled={busy} onClick={() => void notMine()}>Close this order</Button>
                <Button variant="outline" className="h-11" onClick={() => setAskNotMine(false)}>Go back</Button>
              </div>
            </div>
          ) : (
            <button type="button" className="mx-auto block min-h-11 px-4 text-sm text-muted-foreground underline" onClick={() => setAskNotMine(true)}>Not my order</button>
          )}
        </>
      )}
      {(screen === 'receipt' || screen === 'confirming') && callButton('outline')}
    </Shell>
  );
}

function Shell({ children }: { children: ReactNode }) {
  return (
    <main className="mx-auto w-full max-w-md space-y-5 px-4 py-6">
      {children}
      <p className="pt-2 text-center text-xs text-muted-foreground">Payment page by {brand.name}</p>
    </main>
  );
}

function Message({ icon, title, body, children }: { icon: ReactNode; title: string; body: string; children?: ReactNode }) {
  return (
    <section className="space-y-4 rounded-2xl border bg-card p-6 text-center">
      <div className="mx-auto grid size-16 place-items-center rounded-full bg-primary/10 text-primary">{icon}</div>
      <div><h2 className="text-lg font-bold">{title}</h2><p className="mt-1 text-sm">{body}</p></div>
      {children}
    </section>
  );
}

function Order({ view }: { view: PayView }) {
  return (
    <section aria-label={`Order ${view.code}`} className="rounded-2xl border bg-card p-4">
      <div className="flex flex-wrap justify-between gap-x-3 text-sm text-muted-foreground"><span>For {view.firstName}</span><span>{view.code} <TestBadge code={view.code} /></span></div>
      <ul className="mt-3 space-y-2">
        {view.items.map((i, n) => (
          <li key={n} className="flex justify-between gap-3">
            <span className="min-w-0 break-words"><b className="tabular-nums">{i.quantity} ×</b> {i.name}{i.options && <span className="block text-sm text-muted-foreground">{i.options}</span>}</span>
            <span className="shrink-0 tabular-nums">{i.total === 0 ? 'Free' : exactMoney(i.total)}</span>
          </li>
        ))}
      </ul>
      <dl className="mt-3 space-y-1 border-t pt-3 text-sm">
        {view.charges.map((c) => <div key={c.label} className="flex justify-between gap-3"><dt className="text-muted-foreground">{c.label}</dt><dd className="tabular-nums">{exactMoney(c.amount)}</dd></div>)}
        <div className="flex justify-between gap-3 pt-1 text-xl font-bold"><dt>Total</dt><dd className="tabular-nums">{exactMoney(view.total)}</dd></div>
      </dl>
      <p className="mt-3 border-t pt-3 text-sm">
        <b>{view.fulfillmentType === 'DELIVERY' ? `Delivery${view.area ? ` to ${view.area}` : ''}` : 'You collect it from the restaurant'}</b>
        {view.scheduledFor && `, ${whenText(view.scheduledFor)}`}
      </p>
    </section>
  );
}

export function Receipt({ view }: { view: PayView }) {
  const t = view.tracking;
  if (t?.status.startsWith('CANCELLED') || t?.status === 'REFUNDED') {
    return <Message icon={<AlertCircle className="size-8" aria-hidden />} title="This order was cancelled" body={view.message ?? 'Please call the restaurant about your payment.'} />;
  }
  return (
    <section className="space-y-3 rounded-2xl border border-success/40 bg-success/10 p-5 text-center">
      <CheckCircle2 className="mx-auto size-12 text-success" aria-hidden />
      <h2 className="text-xl font-bold">Paid. Thank you, {view.firstName}.</h2>
      {t && (
        <p className="text-base">
          <b>{t.label}</b>
          {t.etaMin ? <><br />About {t.etaMin} minutes</> : t.readyAt ? <><br />Ready at about {fmtDate(t.readyAt, { hour: 'numeric', minute: '2-digit' })}</> : null}
        </p>
      )}
      {view.message && <Note>{view.message}</Note>}
      {view.pickupCode && (
        <div className="rounded-xl border bg-card p-3">
          <p className="text-sm">Show this code when you collect</p>
          <p className="text-3xl font-bold tracking-widest tabular-nums">{view.pickupCode}</p>
        </div>
      )}
      {view.deliveryCode && (
        <div data-bug-mask className="rounded-xl border bg-card p-3">
          <p className="text-sm">Give this code to the rider when your food arrives</p>
          <p className="text-3xl font-bold tracking-widest tabular-nums">{view.deliveryCode}</p>
        </div>
      )}
      <p className="text-sm">You can close this page. Open the same link again to see how your order is doing.</p>
    </section>
  );
}

/** The clock is silent for screen readers, except when little time is left. */
function TimeLeft({ expiresAt, skew }: { expiresAt: string; skew: number }) {
  const left = msLeft(expiresAt, useNow(skew));
  const minutes = Math.ceil(left / 60_000);
  return (
    <div className="text-center text-sm">
      <p role="timer" aria-live="off">{left > 0 ? <>Pay within <b className="text-lg tabular-nums">{clock(left)}</b></> : 'The time to pay is over. Checking…'}</p>
      <p aria-live="polite" className="sr-only">{left > 0 && minutes <= 5 ? `${minutes} ${minutes === 1 ? 'minute' : 'minutes'} left to pay` : ''}</p>
    </div>
  );
}
