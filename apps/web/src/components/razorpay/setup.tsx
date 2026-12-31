'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { toast } from 'sonner';
import { Check, ChevronDown, Copy, ExternalLink, Eye, EyeOff, Loader2, RefreshCw, ShieldCheck } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import type { RzpSetupStatus } from '@/lib/razorpay-types';
import { cn } from '@/lib/utils';
import { BusyButton, LoadError, StatusBadge } from './parts';
import { BLOCKER_STEP, firstOpenStep, getJson, hasOwnKeys, ownWebhookUrl, readiness, stepStates, whenIst, type StepId, type StepState } from './shared';

/** Guided Razorpay connection, shared by the restaurant admin and the super admin (`scope="platform"`). */
export function RazorpaySetup({ restaurantId, scope }: { restaurantId: string; scope: 'admin' | 'platform' }) {
  const [status, setStatus] = useState<RzpSetupStatus | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const qs = scope === 'platform' ? `?restaurantId=${encodeURIComponent(restaurantId)}` : '';
  const statusUrl = `/api/${scope}/razorpay/status${qs}`;

  const load = useCallback(async () => {
    setBusy(true);
    setError(null);
    try {
      setStatus(await getJson<RzpSetupStatus>(statusUrl));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }, [statusUrl]);
  useEffect(() => { void load(); }, [load]);

  if (!status) {
    return error ? <LoadError message={error} onRetry={load} /> : (
      <div role="status" className="space-y-3">
        <span className="sr-only">Checking your Razorpay connection</span>
        <Skeleton className="h-44 rounded-xl" />
        <Skeleton className="h-16 rounded-xl" />
        <Skeleton className="h-16 rounded-xl" />
      </div>
    );
  }
  return (
    <div className="space-y-4">
      {error && <LoadError message={`This may be out of date. ${error}`} onRetry={load} />}
      <SetupView status={status} restaurantId={restaurantId} qs={qs} busy={busy} reload={load} />
    </div>
  );
}

const STEPS: { id: StepId; title: string }[] = [
  { id: 'keys', title: 'Get your keys from Razorpay' },
  { id: 'test', title: 'Paste your keys and test them' },
  { id: 'webhook', title: 'Tell Razorpay where to send updates' },
  { id: 'secret', title: 'Save the secret and connect' },
  { id: 'website', title: 'Get your website approved' },
  { id: 'ready', title: 'Check that you are ready' },
];
const STATE_LABEL: Record<StepState, string> = { done: 'Done', todo: 'To do', check: 'Check in Razorpay' };

export function SetupView({ status, restaurantId, qs = '', busy = false, reload }: {
  status: RzpSetupStatus;
  restaurantId: string;
  qs?: string;
  busy?: boolean;
  reload: () => Promise<void>;
}) {
  const own = hasOwnKeys(status);
  const states = stepStates(status);
  const webhookUrl = ownWebhookUrl(status, restaurantId);
  const [open, setOpen] = useState<StepId | null>(() => firstOpenStep(status));
  const [keyId, setKeyId] = useState('');
  const [keySecret, setKeySecret] = useState('');
  const [webhookSecret, setWebhookSecret] = useState('');
  /** Keys that passed the test, so step 4 can tell whether they were edited since. */
  const [tested, setTested] = useState('');
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const disconnectButton = useRef<HTMLButtonElement>(null);
  const headers = useRef<Partial<Record<StepId, HTMLButtonElement | null>>>({});

  function goTo(id: StepId) {
    setFormError(null);
    setOpen(id);
    requestAnimationFrame(() => {
      headers.current[id]?.focus();
      headers.current[id]?.scrollIntoView({ block: 'start' });
    });
  }

  const typedKeys = `${keyId.trim()} ${keySecret.trim()}`;
  const passed = tested !== '' && tested === typedKeys;
  const typedMode = keyId.trim().startsWith('rzp_test_') ? 'test' : 'live';

  /** Step 2 tests only. Step 4 saves, because Razorpay and Flavrly need the same webhook secret first. */
  async function submit(action: 'test' | 'save') {
    if (!/^rzp_(test|live)_\w+$/.test(keyId.trim())) return setFormError('The Key ID should start with rzp_test_ or rzp_live_. Copy it again from Razorpay.');
    if (!keySecret.trim()) return setFormError('Paste the Key Secret as well.');
    if (action === 'save' && !webhookSecret.trim()) return setFormError('Enter the webhook secret you used in Razorpay.');
    setFormError(null);
    setSaving(true);
    // The test endpoint wants every field, so the secret for step 3 is created here if there is none yet.
    const secret = webhookSecret.trim() || newSecret();
    const init = {
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ config: { keyId: keyId.trim(), keySecret: keySecret.trim(), webhookSecret: secret } }),
    };
    try {
      if (action === 'test') {
        const r = await getJson<{ ok: boolean; error?: string }>(`/api/admin/integrations/RAZORPAY/test${qs}`, { method: 'POST', ...init });
        if (!r.ok) throw new Error(`Razorpay did not accept these keys. ${r.error ?? ''}`);
        setWebhookSecret(secret);
        setTested(typedKeys);
        toast.success('Razorpay accepted your keys. They are saved in step 4.');
        goTo('webhook');
        return;
      }
      await getJson(`/api/admin/integrations/RAZORPAY${qs}`, { method: 'PUT', ...init });
      toast.success('Razorpay keys and webhook secret saved.');
      setKeyId(''); setKeySecret(''); setWebhookSecret(''); setTested('');
      await reload();
      goTo('website');
    } catch (e) {
      setFormError((e as Error).message);
    } finally {
      setSaving(false);
    }
  }

  const errorBox = formError && (
    <p role="alert" className="rounded-md border border-destructive/40 bg-destructive/5 p-3 text-sm">{formError}</p>
  );
  const keyFields = (prefix: string) => (
    <>
      <div className="space-y-1.5">
        <Label htmlFor={`${prefix}-key-id`}>Key ID</Label>
        <Input id={`${prefix}-key-id`} className="h-11 font-mono" placeholder={status.site === 'demo' ? 'rzp_test_...' : 'rzp_live_...'} autoComplete="off" autoCapitalize="none" spellCheck={false}
          value={keyId} onChange={(e) => setKeyId(e.target.value)} />
        {keyId.trim().startsWith('rzp_test_') && (
          <p className="text-xs text-muted-foreground">{status.site === 'demo' ? 'These are test keys. No real money moves.' : 'These are test keys. Use them on the Test Mode tab. This page needs live keys.'}</p>
        )}
      </div>
      <SecretField id={`${prefix}-key-secret`} label="Key Secret" value={keySecret} onChange={setKeySecret} />
    </>
  );
  const submitButton = (action: 'test' | 'save', label: string) => (
    <BusyButton className="w-full sm:w-auto" busy={saving} onClick={() => submit(action)}>
      {saving ? <><Loader2 className="animate-spin" /> Testing with Razorpay...</> : label}
    </BusyButton>
  );

  const panels: Record<StepId, React.ReactNode> = {
    keys: (
      <>
        <ol className="list-decimal space-y-2 pl-5 text-sm">
          <li>Sign in to Razorpay with the account that belongs to the business receiving the money.</li>
          <li>Open <b>Account &amp; Settings</b>, then <b>API Keys</b>.</li>
          <li>Generate a key. Razorpay shows the <b>Key Secret</b> only once, so keep that page open until step 4 is done.</li>
        </ol>
        <p className="text-sm text-muted-foreground">Live keys appear only after Razorpay has approved your business. {status.site === 'demo' ? 'This demo site takes test keys only: switch the Razorpay Dashboard to Test Mode.' : 'Until then, practise on the Test Mode tab.'}</p>
        <div className="flex flex-wrap gap-2">
          <Button asChild variant="outline" className="h-11"><a href="https://dashboard.razorpay.com/app/keys" target="_blank" rel="noreferrer">Open Razorpay keys <ExternalLink /></a></Button>
          <Button className="h-11" onClick={() => goTo('test')}>I have my keys</Button>
        </div>
      </>
    ),
    test: (
      <>
        {own && <p className="text-sm">Connected with key <span className="font-mono">{status.keyIdMasked}</span>. Fill this in only to change keys. The change is saved in step 4.</p>}
        {keyFields('rzp')}
        <p className="flex items-start gap-2 text-xs text-muted-foreground"><ShieldCheck className="mt-0.5 size-4 shrink-0 text-success" aria-hidden /> We test your keys with Razorpay now and save them in step 4, encrypted. Keep this page open until then, or you will need to paste them again. Once saved, we never show the secret again.</p>
        {errorBox}
        {submitButton('test', 'Test these keys')}
      </>
    ),
    webhook: (
      <>
        {passed && <p className="flex items-start gap-2 rounded-lg border border-success/40 bg-success/10 p-3 text-sm"><Check className="mt-0.5 size-4 shrink-0 text-success" aria-hidden /> Razorpay accepted your keys. They are not saved yet, so keep this page open until step 4 is done.</p>}
        <p className="text-sm">A webhook is how Razorpay tells us that a payment or refund went through. In Razorpay open <b>Account &amp; Settings</b>, <b>Webhooks</b>, <b>Add New Webhook</b> and fill in these three things.</p>
        {(keyId || (own && status.mode)) && <p className="text-sm">Switch the Razorpay Dashboard to <b>{(keyId ? typedMode : status.mode) === 'test' ? 'Test' : 'Live'} Mode</b> first, to match your keys. Each mode has its own webhooks.</p>}
        {webhookUrl
          ? <CopyRow label="Webhook URL" value={webhookUrl} />
          : <p role="alert" className="text-sm">The webhook address is not available yet. Press Check again at the top.</p>}
        <div className="space-y-2">
          <h4 className="text-sm font-medium">Secret</h4>
          <p className="text-sm text-muted-foreground">Razorpay lets you choose this. Use the same one here and there. {own && status.webhookSecretSet && 'You already saved one. A new one replaces it, so change it in Razorpay too, or enter the old one in step 4.'}</p>
          {webhookSecret
            ? <CopyRow label="Webhook secret" value={webhookSecret} />
            : <Button variant="outline" className="h-11" onClick={() => setWebhookSecret(newSecret())}>Create a strong secret for me</Button>}
        </div>
        <div className="space-y-2">
          <h4 className="text-sm font-medium">Active events: tick these {status.webhookEvents.length}</h4>
          <ul className="grid gap-x-4 gap-y-1 rounded-lg border bg-muted/30 p-3 font-mono text-xs sm:grid-cols-2">
            {status.webhookEvents.map((e) => <li key={e} className="break-all">{e}</li>)}
          </ul>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button asChild variant="outline" className="h-11"><a href="https://dashboard.razorpay.com/app/webhooks" target="_blank" rel="noreferrer">Open Razorpay webhooks <ExternalLink /></a></Button>
          <Button className="h-11" onClick={() => goTo('secret')}>I added the webhook</Button>
        </div>
      </>
    ),
    secret: (
      <>
        <p className="text-sm">{own && status.webhookSecretSet ? 'A secret is saved. Fill this in only to change it.' : 'Online payments stay off until this is saved, because without it we cannot tell a real Razorpay message from a fake one.'}</p>
        <SecretField id="rzp-webhook-secret" label="Webhook secret" value={webhookSecret} onChange={setWebhookSecret} />
        {/* The save endpoint needs the keys every time, and stored ones never come back to the browser. */}
        {tested !== typedKeys && (
          <fieldset className="space-y-3 rounded-lg border p-3">
            <legend className="px-1 text-sm font-medium">Your keys again</legend>
            <p className="text-xs text-muted-foreground">We do not keep keys on screen, so paste them once more to save this.</p>
            {keyFields('rzp-confirm')}
          </fieldset>
        )}
        {errorBox}
        {submitButton('save', 'Save and connect')}
      </>
    ),
    website: (
      <>
        <p className="text-sm">Razorpay must approve the website your customers pay on. We cannot see this from here, so check it in Razorpay under <b>Account &amp; Settings</b>, <b>Business website details</b>.</p>
        {webhookUrl && <CopyRow label="Website to register" value={new URL(webhookUrl).origin} />}
        <ul className="list-disc space-y-1 pl-5 text-sm">
          <li>Give links to the Terms, Privacy, Refund and Contact pages of that website.</li>
          <li>Keep your FSSAI certificate, PAN and bank details ready.</li>
          <li>Razorpay may ask for a sample invoice and a test customer login.</li>
        </ul>
        {own && status.mode === 'test' && status.site === 'live' && <p className="rounded-lg border border-warning/40 bg-warning/10 p-3 text-sm">You are using test keys. After approval, create live keys and repeat steps 2 to 4 in Live Mode.</p>}
        <Button className="h-11" onClick={() => goTo('ready')}>Continue to the ready check</Button>
      </>
    ),
    ready: (
      <>
        <ul className="space-y-2 text-sm">
          {readiness(status).map((r) => <ReadyRow key={r.text} {...r} />)}
        </ul>
        <p className="text-sm text-muted-foreground">Once everything is ready, place one small order yourself, pay it, refund it, and follow that payment to your bank statement.</p>
        <BusyButton variant="outline" busy={busy} onClick={reload}><RefreshCw className={busy ? 'animate-spin' : ''} /> Check again</BusyButton>
      </>
    ),
  };

  return (
    <div className="space-y-4">
      <StatusCard status={status} busy={busy} reload={reload} goTo={goTo} gatewaysHref={qs ? '#gateways' : '/admin/settings?tab=integrations'} />

      <ol className="space-y-2">
        {STEPS.map(({ id, title }, i) => {
          const isOpen = open === id;
          return (
            <li key={id} className="rounded-xl border bg-card shadow-sm">
              <h3>
                <button
                  type="button"
                  ref={(el) => { headers.current[id] = el; }}
                  aria-expanded={isOpen}
                  aria-controls={`rzp-step-${id}`}
                  onClick={() => { setFormError(null); setOpen(isOpen ? null : id); }}
                  className="flex min-h-14 w-full scroll-mt-20 items-center gap-3 rounded-xl px-4 py-3 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <span aria-hidden className={cn('grid size-7 shrink-0 place-items-center rounded-full text-xs font-bold',
                    states[id] === 'done' ? 'bg-success/15 text-foreground' : isOpen ? 'bg-berry text-white' : 'bg-muted text-foreground')}>
                    {states[id] === 'done' ? <Check className="size-4 text-success" /> : i + 1}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-semibold">{title}</span>
                    <span className="block text-xs text-muted-foreground">{id === 'test' && passed ? 'Passed, not saved yet' : STATE_LABEL[states[id]]}</span>
                  </span>
                  <ChevronDown aria-hidden className={cn('size-4 shrink-0 transition-transform motion-reduce:transition-none', isOpen && 'rotate-180')} />
                </button>
              </h3>
              <div id={`rzp-step-${id}`} hidden={!isOpen} className="border-t px-4 py-4 sm:pl-14">
                {isOpen && <div className="max-w-2xl space-y-4">{panels[id]}</div>}
              </div>
            </li>
          );
        })}
      </ol>

      {(own || (status.connection === 'FAILED' && !status.inherited)) && (
        <Button ref={disconnectButton} variant="outline" className="h-11" onClick={() => setConfirming(true)}>Disconnect Razorpay</Button>
      )}
      <DisconnectDialog open={confirming} onOpenChange={setConfirming} openPayments={status.openPayments} qs={qs} opener={disconnectButton}
        onDone={async () => { await reload(); goTo('keys'); }} />
    </div>
  );
}

function StatusCard({ status: s, busy, reload, goTo, gatewaysHref }: { status: RzpSetupStatus; busy: boolean; reload: () => void; goTo: (id: StepId) => void; gatewaysHref: string }) {
  const headline = s.acceptingPayments
    ? s.mode === 'test' ? 'Razorpay is working in Test Mode' : 'Customers can pay with Razorpay'
    : s.connection === 'FAILED' ? 'Your Razorpay connection stopped working'
    : s.connection === 'CONNECTED' ? 'Razorpay is connected, but not taking payments'
    : 'Razorpay is not connected yet';
  const gateway =
    s.activeGateway === 'PHONEPE'
      ? s.connection === 'CONNECTED' ? 'PhonePe. Razorpay is connected but not used for new payments.' : 'PhonePe'
      : s.activeGateway === 'RAZORPAY' ? 'Razorpay' : 'None. Customers cannot pay online.';
  const facts: [string, React.ReactNode][] = [
    ['Mode', s.mode === 'live' ? <StatusBadge key="m" tone="success">Live: real money</StatusBadge> : s.mode === 'test' ? <StatusBadge key="m" tone="warning">Test: no real money</StatusBadge> : 'Not set'],
    ['Money goes to', s.owner ? `${s.owner.name}'s Razorpay account${s.inherited ? '. This restaurant uses their connection.' : ''}` : 'No account yet'],
    ['Customers pay through', gateway],
    ['Last message from Razorpay', s.lastWebhookAt ? whenIst(s.lastWebhookAt) : 'None yet'],
  ];
  return (
    <Card className="overflow-hidden">
      <CardContent className="space-y-4 bg-gradient-to-br from-primary/5 via-card to-card p-4 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <h2 className="display text-xl font-semibold" aria-live="polite">{headline}</h2>
          <BusyButton variant="outline" busy={busy} onClick={reload}><RefreshCw className={busy ? 'animate-spin' : ''} /> Check again</BusyButton>
        </div>
        <dl className="grid gap-x-6 gap-y-3 text-sm sm:grid-cols-2">
          {facts.map(([k, v]) => <div key={k}><dt className="text-xs text-muted-foreground">{k}</dt><dd className="mt-0.5 font-medium">{v}</dd></div>)}
        </dl>
        {s.inherited && <p className="text-sm text-muted-foreground">Follow the steps below only if this restaurant should receive money in its own account.</p>}
        {s.lastError && <p className="break-words rounded-md border border-destructive/40 bg-destructive/5 p-3 text-sm">Last problem from Razorpay: {s.lastError}</p>}
        {s.blockers.length > 0 && (
          <div>
            <h3 className="text-sm font-semibold">What is stopping payments</h3>
            <ul className="mt-2 divide-y rounded-lg border bg-card">
              {s.blockers.map((b) => {
                const step = BLOCKER_STEP[b.code];
                const link = 'inline-flex min-h-11 items-center underline underline-offset-4';
                return (
                  <li key={b.code} className="flex flex-wrap items-center justify-between gap-2 p-3 text-sm">
                    <span className="min-w-0">{b.message}</span>
                    {!step
                      ? b.code === 'PHONEPE_ACTIVE' ? <Link className={link} href={gatewaysHref}>Open payment gateways</Link> : <span className="text-muted-foreground">Contact Flavrly support</span>
                      // The parent brand's keys cannot be fixed from this restaurant.
                      : s.inherited ? <span className="text-muted-foreground">Ask {s.owner?.name ?? 'the parent brand'} to fix this</span>
                      : <Button variant="secondary" className="h-11" onClick={() => goTo(step)}>Fix in step {STEPS.findIndex((x) => x.id === step) + 1}</Button>}
                  </li>
                );
              })}
            </ul>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

function DisconnectDialog({ open, onOpenChange, openPayments, qs, opener, onDone }: {
  open: boolean; onOpenChange: (v: boolean) => void; openPayments: number; qs: string; opener: React.RefObject<HTMLButtonElement | null>; onDone: () => Promise<void>;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function disconnect() {
    setBusy(true);
    setError(null);
    try {
      await getJson(`/api/admin/integrations/RAZORPAY${qs}`, { method: 'DELETE' });
      toast.success('Razorpay disconnected.');
      onOpenChange(false);
      await onDone();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Dialog open={open} onOpenChange={(v) => { setError(null); onOpenChange(v); }}>
      <DialogContent onCloseAutoFocus={(e) => { e.preventDefault(); opener.current?.focus(); }}>
        <DialogHeader>
          <DialogTitle>Disconnect Razorpay?</DialogTitle>
          <DialogDescription>{disconnectWarning(openPayments)}</DialogDescription>
        </DialogHeader>
        <p className="text-sm">New customers cannot pay with these keys after this. If a parent brand has Razorpay connected, this restaurant starts using that account and the money goes there.</p>
        {error && <p role="alert" className="rounded-md border border-destructive/40 bg-destructive/5 p-3 text-sm">{error}</p>}
        <DialogFooter className="gap-2">
          <Button variant="outline" className="h-11" onClick={() => onOpenChange(false)}>Keep it connected</Button>
          <BusyButton variant="destructive" busy={busy} onClick={disconnect}>{busy && <Loader2 className="animate-spin" />} Disconnect</BusyButton>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function disconnectWarning(openPayments: number): string {
  if (openPayments === 0) return 'No payments are open right now.';
  const n = openPayments === 1 ? '1 payment is' : `${openPayments} payments are`;
  return `${n} still open. A customer may be paying right now. It is safer to wait until this reaches zero.`;
}

export function SecretField({ id, label, value, onChange }: { id: string; label: string; value: string; onChange: (v: string) => void }) {
  const [show, setShow] = useState(false);
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{label}</Label>
      <div className="relative">
        <Input id={id} type={show ? 'text' : 'password'} className="h-11 pr-12 font-mono" autoComplete="new-password" autoCapitalize="none" spellCheck={false}
          value={value} onChange={(e) => onChange(e.target.value)} />
        <button type="button" aria-label={`${show ? 'Hide' : 'Show'} ${label}`} onClick={() => setShow(!show)}
          className="absolute inset-y-0 right-0 grid w-11 place-items-center rounded-md text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
          {show ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
        </button>
      </div>
    </div>
  );
}

export function CopyRow({ label, value }: { label: string; value: string }) {
  const [copied, setCopied] = useState(false);
  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      toast.error('Could not copy. Select the text and copy it yourself.');
    }
  }
  return (
    <div>
      <div className="text-xs text-muted-foreground">{label}</div>
      <div className="mt-1 flex items-center gap-2 rounded-lg border bg-muted/30 p-1 pl-3">
        <code data-bug-mask className="min-w-0 flex-1 select-all break-all py-2 text-xs">{value}</code>
        <Button variant="outline" className="h-11 shrink-0" aria-label={`Copy ${label}`} onClick={copy}>{copied ? <Check /> : <Copy />} <span aria-live="polite">{copied ? 'Copied' : 'Copy'}</span></Button>
      </div>
    </div>
  );
}

export function ReadyRow({ ok, text }: { ok: boolean; text: string }) {
  return <li className="flex items-start gap-2"><span className="shrink-0 whitespace-nowrap"><StatusBadge tone={ok ? 'success' : 'warning'}>{ok ? 'OK' : 'Not yet'}</StatusBadge></span> <span className="min-w-0 pt-0.5">{text}</span></li>;
}

export function newSecret(): string {
  return Array.from(crypto.getRandomValues(new Uint8Array(24)), (b) => b.toString(16).padStart(2, '0')).join('');
}
