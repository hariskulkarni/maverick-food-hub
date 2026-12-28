'use client';
import { useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';
import { ExternalLink, Loader2, RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import { brand } from '@/lib/brand';
import { openRazorpayCheckout } from '@/lib/razorpay-checkout';
import type { RzpTestPayment, RzpTestStatus } from '@/lib/razorpay-types';
import { BusyButton, LoadError, StatusBadge, type Tone } from './parts';
import { CopyRow, newSecret, ReadyRow, SecretField } from './setup';
import { getJson, inr, whenIst } from './shared';

const CHECK: Record<RzpTestStatus['checks'][number]['id'], string> = {
  keys: 'Test keys saved and accepted by Razorpay',
  payment: 'A test payment went through the checkout',
  webhook: 'Razorpay told us about a payment (webhook)',
  refund: 'A test refund was completed',
  refundWebhook: 'Razorpay told us about a refund (webhook)',
  link: 'A payment link was paid, as at the door',
};
const STATUS: Record<RzpTestPayment['status'], [string, Tone]> = {
  OPEN: ['Not paid yet', 'muted'], AUTHORIZED: ['Approved, not collected yet', 'warning'], PAID: ['Paid', 'success'], FAILED: ['Failed', 'destructive'],
};
const REFUND: Record<NonNullable<RzpTestPayment['refundStatus']>, string> = {
  PENDING: 'Refund sent, waiting for Razorpay', COMPLETED: 'Refunded', FAILED: 'Refund failed',
};

/** Rupees typed by a person as paise, or null. */
export function toPaise(v: string): number | null {
  if (!/^\d{1,5}(\.\d{1,2})?$/.test(v.trim())) return null;
  const paise = Math.round(Number(v) * 100);
  return paise >= 100 && paise <= 1_000_000 ? paise : null;
}

/** Practise with Razorpay's pretend money on the real site. Nothing here creates an order. */
export function RazorpayTestMode({ restaurantId, scope, onGoLive }: { restaurantId: string; scope: 'admin' | 'platform'; onGoLive?: () => void }) {
  const qs = scope === 'platform' ? `?restaurantId=${encodeURIComponent(restaurantId)}` : '';
  const url = `/api/admin/razorpay/test${qs}`;
  const [status, setStatus] = useState<RzpTestStatus | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const load = useCallback(async () => {
    setLoading(true);
    try {
      setStatus(await getJson<RzpTestStatus>(url));
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, [url]);
  useEffect(() => { void load(); }, [load]);

  if (!status) {
    return error ? <LoadError message={error} onRetry={load} /> : <div role="status"><span className="sr-only">Loading Test Mode</span><Skeleton className="h-64 rounded-xl" /></div>;
  }
  return (
    <div className="space-y-4">
      {error && <LoadError message={`This may be out of date. ${error}`} onRetry={load} />}
      <TestModeView status={status} url={url} paymentsUrl={(id) => `/api/admin/razorpay/test/payments${id ? `/${id}` : ''}${qs}`} loading={loading} reload={load} onStatus={setStatus} onGoLive={onGoLive} />
    </div>
  );
}

export function TestModeView({ status: s, url, paymentsUrl, loading = false, reload, onStatus, onGoLive }: {
  status: RzpTestStatus; url: string; paymentsUrl: (id?: string) => string; loading?: boolean; reload: () => Promise<void>; onStatus: (s: RzpTestStatus) => void; onGoLive?: () => void;
}) {
  const [editing, setEditing] = useState(false);
  const [keyId, setKeyId] = useState('');
  const [keySecret, setKeySecret] = useState('');
  /** Known only until this page is left: the server never sends it back. */
  const [webhookSecret, setWebhookSecret] = useState('');
  const [amount, setAmount] = useState('10');
  /** What is running now: 'save', 'remove', 'CHECKOUT', 'LINK' or a payment id. */
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const done = s.checks.every((c) => c.ok);

  async function run(what: string, work: () => Promise<string>) {
    if (busy) return;
    setBusy(what);
    setError(null);
    setNote('');
    try {
      setNote(await work());
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  }
  const send = <T,>(to: string, method: string, body?: unknown) =>
    getJson<T>(to, { method, headers: { 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });

  const save = () => run('save', async () => {
    const secret = webhookSecret || newSecret();
    onStatus(await send<RzpTestStatus>(url, 'PUT', { keyId: keyId.trim(), keySecret: keySecret.trim(), webhookSecret: secret }));
    setWebhookSecret(secret);
    setKeyId(''); setKeySecret(''); setEditing(false);
    return 'Test keys saved. Now add the webhook in Razorpay.';
  });
  const remove = () => run('remove', async () => {
    onStatus(await send<RzpTestStatus>(url, 'DELETE'));
    setWebhookSecret('');
    return 'Test keys removed.';
  });

  const start = (kind: 'CHECKOUT' | 'LINK') => run(kind, async () => {
    const paise = toPaise(amount);
    if (!paise) throw new Error('Enter an amount from ₹1 to ₹10,000.');
    const { payment, publicKey, gatewayOrderId } = await send<{ payment: RzpTestPayment; publicKey: string; gatewayOrderId: string | null }>(paymentsUrl(), 'POST', { kind, amountPaise: paise });
    if (kind === 'LINK') {
      await reload();
      return 'Payment link created. Open it from the list below, pay, then press Check again.';
    }
    const outcome = await openRazorpayCheckout({
      orderId: payment.id, publicKey, providerOrderId: gatewayOrderId!, amount: paise / 100, currency: 'INR', name: brand.name,
      confirm: async (r) => (await send<RzpTestPayment>(paymentsUrl(payment.id), 'POST', { action: 'confirm', ...r })).status === 'PAID',
    });
    if (outcome.kind !== 'PAID') await send(paymentsUrl(payment.id), 'POST', { action: 'check' }).catch(() => {});
    await reload();
    if (outcome.kind === 'LOAD_FAILED') throw new Error('The Razorpay window did not open. Turn off ad blockers and try again.');
    return outcome.kind === 'PAID' ? 'Test payment received.'
      : outcome.kind === 'CONFIRMING' ? 'Razorpay took the test payment, but we could not confirm it yet. Press Check again in the list.'
      : outcome.reason ? `Declined, as a customer would see it: ${outcome.reason}` : 'The window was closed. The list shows what Razorpay recorded.';
  });
  const act = (p: RzpTestPayment, body: { action: 'check' } | { action: 'refund'; amountPaise: number }) => run(p.id, async () => {
    const after = await send<RzpTestPayment>(paymentsUrl(p.id), 'POST', body);
    await reload();
    return body.action === 'check' ? `Checked: ${STATUS[after.status][0].toLowerCase()}.` : `${REFUND[after.refundStatus ?? 'PENDING']}.`;
  });

  const form = !s.keyIdMasked || editing;
  return (
    <div className="space-y-4">
      <Card className="overflow-hidden">
        <CardContent className="space-y-4 bg-gradient-to-br from-warning/10 via-card to-card p-4 sm:p-6">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0">
              <h2 className="display text-xl font-semibold">{done ? 'Test Mode: everything works' : 'Try Razorpay with pretend money'}</h2>
              <p className="mt-1 text-sm text-muted-foreground">Real Razorpay windows, no real money. Test payments never create an order, so they cannot reach your kitchen, sales or payouts. Your live keys are not touched.</p>
            </div>
            <BusyButton variant="outline" busy={loading} onClick={reload}><RefreshCw className={loading ? 'animate-spin' : ''} /> Refresh</BusyButton>
          </div>
          <ul className="space-y-2 text-sm" aria-label="Test Mode checks">{s.checks.map((c) => <ReadyRow key={c.id} ok={c.ok} text={CHECK[c.id]} />)}</ul>
          {done && onGoLive && <Button className="h-11" onClick={onGoLive}>Continue to Live Mode</Button>}
        </CardContent>
      </Card>

      <div aria-live="polite">{note && <p className="rounded-lg border bg-muted/30 p-3 text-sm">{note}</p>}</div>
      {error && <p role="alert" className="rounded-md border border-destructive/40 bg-destructive/5 p-3 text-sm">{error}</p>}

      <Step title="1. Test keys">
        {form ? (
          <>
            <p className="text-sm">In the Razorpay Dashboard switch to <b>Test Mode</b>, then open <b>Account &amp; Settings</b>, <b>API Keys</b> and generate a key. No business approval is needed for this.</p>
            <Button asChild variant="outline" className="h-11"><a href="https://dashboard.razorpay.com/app/keys" target="_blank" rel="noreferrer">Open Razorpay keys <ExternalLink /></a></Button>
            <div className="space-y-1.5">
              <Label htmlFor="rzp-test-id">Test Key ID</Label>
              <Input id="rzp-test-id" className="h-11 font-mono" placeholder="rzp_test_..." autoComplete="off" autoCapitalize="none" spellCheck={false} value={keyId} onChange={(e) => setKeyId(e.target.value)} />
            </div>
            <SecretField id="rzp-test-secret" label="Test Key Secret" value={keySecret} onChange={setKeySecret} />
            <div className="flex flex-wrap gap-2">
              <BusyButton busy={busy !== null} onClick={save}>{busy === 'save' && <Loader2 className="animate-spin" />} Check and save</BusyButton>
              {editing && <Button variant="outline" className="h-11" onClick={() => setEditing(false)}>Cancel</Button>}
            </div>
          </>
        ) : (
          <>
            <p className="text-sm">Saved: <span className="font-mono">{s.keyIdMasked}</span></p>
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" className="h-11" onClick={() => { setWebhookSecret(''); setEditing(true); }}>Change keys or webhook secret</Button>
              <BusyButton variant="outline" busy={busy !== null} onClick={remove}>Remove test keys</BusyButton>
            </div>
          </>
        )}
      </Step>

      {s.keyIdMasked && (
        <>
          <Step title="2. Webhook">
            <p className="text-sm">Still in Razorpay <b>Test Mode</b>, open <b>Account &amp; Settings</b>, <b>Webhooks</b>, <b>Add New Webhook</b>. Test Mode has its own webhook, separate from the live one. If Razorpay asks for a code in Test Mode, enter 754081.</p>
            <CopyRow label="Test webhook URL" value={s.webhookUrl} />
            {webhookSecret
              ? <CopyRow label="Test webhook secret (shown until you leave this page)" value={webhookSecret} />
              : <p className="text-sm text-muted-foreground">The secret is saved and no longer shown. Lost it? Save your test keys again to get a new one.</p>}
            <h4 className="text-sm font-medium">Active events: tick these {s.webhookEvents.length}</h4>
            <ul className="grid gap-x-4 gap-y-1 rounded-lg border bg-muted/30 p-3 font-mono text-xs sm:grid-cols-2">{s.webhookEvents.map((e) => <li key={e} className="break-all">{e}</li>)}</ul>
          </Step>

          <Step title="3. Pay and refund">
            <ul className="list-disc space-y-1 pl-5 text-sm">
              <li>Card that works: <span className="font-mono">4100 2800 0000 1007</span>, any future date, any CVV, OTP <span className="font-mono">1234</span>.</li>
              <li>Card that is declined: <span className="font-mono">4100 2800 0006 0003</span>.</li>
              <li>UPI ID that works: <span className="font-mono">success@razorpay</span>. UPI ID that fails: <span className="font-mono">failure@razorpay</span>.</li>
              <li>UPI apps and QR codes work only in Live Mode.</li>
            </ul>
            <div className="max-w-40 space-y-1.5">
              <Label htmlFor="rzp-test-amount">Amount (₹)</Label>
              <Input id="rzp-test-amount" className="h-11" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} />
            </div>
            <div className="flex flex-wrap gap-2">
              <BusyButton busy={busy !== null} onClick={() => start('CHECKOUT')}>{busy === 'CHECKOUT' && <Loader2 className="animate-spin" />} Make a test payment</BusyButton>
              <BusyButton variant="outline" busy={busy !== null} onClick={() => start('LINK')}>{busy === 'LINK' && <Loader2 className="animate-spin" />} Create a payment link</BusyButton>
            </div>
            {s.payments.length > 0 && (
              <ul className="divide-y rounded-lg border" aria-label="Recent test payments">
                {s.payments.map((p) => {
                  const left = p.amountPaise - p.refundedPaise;
                  const half = Math.floor(p.amountPaise / 2);
                  return (
                    <li key={p.id} className="space-y-2 p-3 text-sm">
                      <div className="flex flex-wrap items-center gap-2">
                        <b className="tabular-nums">{inr(p.amountPaise)}</b>
                        <StatusBadge tone={STATUS[p.status][1]}>{STATUS[p.status][0]}</StatusBadge>
                        <span className="text-xs text-muted-foreground">{p.kind === 'LINK' ? 'Payment link' : 'Checkout'} · {whenIst(p.createdAt)}</span>
                      </div>
                      {p.refundStatus && <p>{REFUND[p.refundStatus]}{p.refundedPaise > 0 && `: ${inr(p.refundedPaise)}`}</p>}
                      {p.gatewayPaymentId && <p className="break-all font-mono text-xs text-muted-foreground">{p.gatewayPaymentId}</p>}
                      <div className="flex flex-wrap gap-2">
                        {p.linkUrl && p.status !== 'PAID' && <Button asChild variant="outline" className="h-11"><a href={p.linkUrl} target="_blank" rel="noreferrer">Open link <ExternalLink /></a></Button>}
                        <BusyButton variant="outline" busy={busy !== null} onClick={() => act(p, { action: 'check' })}>{busy === p.id && <Loader2 className="animate-spin" />} Check again</BusyButton>
                        {p.status === 'PAID' && p.refundedPaise === 0 && half >= 100 && <BusyButton variant="outline" busy={busy !== null} onClick={() => act(p, { action: 'refund', amountPaise: half })}>Refund {inr(half)}</BusyButton>}
                        {p.status === 'PAID' && left >= 100 && <BusyButton variant="outline" busy={busy !== null} onClick={() => act(p, { action: 'refund', amountPaise: left })}>Refund {inr(left)}</BusyButton>}
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </Step>
        </>
      )}
    </div>
  );
}

function Step({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="rounded-xl border bg-card p-4 shadow-sm sm:p-6">
      <h3 className="text-sm font-semibold">{title}</h3>
      <div className="mt-3 max-w-2xl space-y-4">{children}</div>
    </section>
  );
}
