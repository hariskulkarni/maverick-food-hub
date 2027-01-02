'use client';
import { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, CircleAlert, Loader2 } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import type { PaymentModeState } from '@/app/api/platform/payment-mode/route';

const URL = '/api/platform/payment-mode';

async function ask<T>(init?: RequestInit): Promise<T> {
  const r = await fetch(URL, { cache: 'no-store', ...init }).catch(() => null);
  if (!r) throw new Error('We could not reach Flavrly. Check your internet connection and try again.');
  const body = (await r.json().catch(() => null)) as (T & { error?: string }) | null;
  if (!r.ok || !body) throw new Error(body?.error ?? 'Something went wrong on our side. Try again in a minute.');
  return body;
}

export function PaymentModeCard({ demo, onTestKeys }: { demo: boolean; /** Opens the test keys of one restaurant. */ onTestKeys: (restaurantId: string) => void }) {
  const router = useRouter();
  const [state, setState] = useState<PaymentModeState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      setState(await ask<PaymentModeState>());
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    }
  }, []);
  useEffect(() => { void load(); }, [load]);

  async function change(mode: 'live' | 'test') {
    setBusy(true);
    try {
      await ask({ method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ mode }) });
      await load();
      router.refresh(); // the notice at the top of the page
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card>
      <CardContent className="space-y-4 p-5">
        {error && <p role="alert" className="rounded-md border border-destructive/40 bg-destructive/5 p-3 text-sm">{error}</p>}
        {state
          ? <PaymentModeView key={state.mode} state={state} demo={demo} busy={busy} onChange={change} onTestKeys={onTestKeys} />
          : error
            ? <Button variant="outline" className="h-11" onClick={() => void load()}>Try again</Button>
            : <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 aria-hidden className="size-4 animate-spin motion-reduce:animate-none" /> Loading the payment mode…</p>}
      </CardContent>
    </Card>
  );
}

export function PaymentModeView({ state, demo, busy, onChange, onTestKeys }: {
  state: PaymentModeState; demo: boolean; busy: boolean; onChange: (mode: 'live' | 'test') => void; onTestKeys: (restaurantId: string) => void;
}) {
  const [asking, setAsking] = useState(false);
  const [typed, setTyped] = useState('');
  const test = state.mode === 'test';
  const next = test ? 'live' : 'test';
  const word = next.toUpperCase();
  const notReady = state.restaurants.filter((r) => !(test ? r.liveReady : r.testReady));
  const sum = (key: 'openLive' | 'openTest') => state.restaurants.reduce((n, r) => n + r[key], 0);

  return (
    <>
      <div className="flex flex-wrap items-center gap-3">
        <h2 className="display text-lg font-semibold">Payment mode</h2>
        <Badge variant={test ? 'warning' : 'success'} className="text-sm text-foreground">{test ? 'Test' : 'Live'}</Badge>
      </div>
      <div className="max-w-prose space-y-1 text-sm">
        <p><b>Live:</b> customers order for real. Online payments use the live keys of each restaurant.</p>
        <p><b>Test:</b> every new order on the whole platform is a test order. It is paid with Razorpay test keys, no real money moves, and it stays out of reports, payouts and rewards.</p>
        <p>An order keeps the mode it was placed in, so open orders and their refunds are not changed by the switch.</p>
      </div>
      <p className="text-sm text-muted-foreground">Open orders: {sum('openLive')} live, {sum('openTest')} test</p>

      {!asking ? (
        <Button className="h-11" variant={test ? 'default' : 'outline'} onClick={() => setAsking(true)}>{test ? 'Go live' : 'Switch to test mode'}</Button>
      ) : (
        <form
          className="space-y-3 rounded-lg border border-warning bg-warning/10 p-4 text-sm"
          onSubmit={(e) => { e.preventDefault(); if (!busy && typed.trim().toUpperCase() === word) onChange(next); }}
        >
          <p className="font-semibold">{test
            ? 'From now on customers order for real and pay real money.'
            : 'Real customers cannot order for real while test mode is on. Everyone sees a notice on every page.'}</p>
          {notReady.length > 0 && (
            <div>
              <p>{test
                ? 'These restaurants have no working live keys. Customers can pay them only with cash on delivery:'
                : 'These restaurants have no test keys. Their test orders can be paid only with cash on delivery:'}</p>
              <ul className="mt-1 list-disc pl-5" translate="no">{notReady.map((r) => <li key={r.id}>{r.name}</li>)}</ul>
            </div>
          )}
          {demo && <p>This is the demo site. It takes no real money in either mode.</p>}
          <div className="max-w-60 space-y-1.5">
            <Label htmlFor="payment-mode-word">{next === 'test' ? 'Type TEST to confirm' : 'Type LIVE to confirm'}</Label>
            <Input id="payment-mode-word" className="h-11 bg-background" autoFocus autoComplete="off" autoCapitalize="characters" spellCheck={false} value={typed} onChange={(e) => setTyped(e.target.value)} />
          </div>
          <div className="flex flex-wrap gap-2">
            <Button type="submit" className="h-11" disabled={busy || typed.trim().toUpperCase() !== word}>
              {busy && <Loader2 aria-hidden className="animate-spin motion-reduce:animate-none" />} {test ? 'Go live' : 'Switch to test mode'}
            </Button>
            <Button type="button" variant="outline" className="h-11" disabled={busy} onClick={() => { setAsking(false); setTyped(''); }}>Cancel</Button>
          </div>
        </form>
      )}

      <ul aria-label="Restaurants and their keys" className="divide-y rounded-lg border text-sm">
        {state.restaurants.map((r) => (
          <li key={r.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 p-3">
            <div className="min-w-0 flex-1 basis-48">
              <div className="break-words font-medium" translate="no">{r.name}</div>
              <div className="text-xs text-muted-foreground">Open orders: {r.openLive} live, {r.openTest} test</div>
            </div>
            <Ready ok={r.liveReady} yes="Live keys ready" no="No live keys" />
            <Ready ok={r.testReady} yes="Test keys ready" no="No test keys" />
            <Button variant="outline" className="h-11" onClick={() => onTestKeys(r.id)} aria-label={`Test keys of ${r.name}`}>Test keys</Button>
          </li>
        ))}
        {state.restaurants.length === 0 && <li className="p-3 text-muted-foreground">No active restaurants.</li>}
      </ul>
    </>
  );
}

function Ready({ ok, yes, no }: { ok: boolean; yes: string; no: string }) {
  const Icon = ok ? CheckCircle2 : CircleAlert;
  return <span className="flex items-center gap-1.5"><Icon aria-hidden className={ok ? 'size-4 text-success' : 'size-4 text-warning'} /> {ok ? yes : no}</span>;
}
