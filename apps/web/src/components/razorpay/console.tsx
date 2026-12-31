'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { toast } from 'sonner';
import { CheckCircle2, ExternalLink, Loader2, RefreshCw } from 'lucide-react';
import { ResponsiveTable, type RTColumn, type RTRow } from '@/components/responsive/responsive-table';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import type { RzpAttention, RzpDisputeRow, RzpPage, RzpPaymentFilter, RzpPaymentRow, RzpRefundFilter, RzpRefundRow, RzpSettlementRow } from '@/lib/razorpay-types';
import { BusyButton, LoadError, StatusBadge, type Tone } from './parts';
import { deadline, getJson, inr, needsAttention, whenIst } from './shared';

type Scope = 'admin' | 'platform';
type Tab = 'payments' | 'refunds' | 'disputes' | 'settlements';
type RowOf = { payments: RzpPaymentRow; refunds: RzpRefundRow; disputes: RzpDisputeRow; settlements: RzpSettlementRow };

const TABS: { id: Tab; label: string }[] = [
  { id: 'payments', label: 'Payments' }, { id: 'refunds', label: 'Refunds' },
  { id: 'disputes', label: 'Disputes' }, { id: 'settlements', label: 'Settlements' },
];

/** Every status we show, in words. Also the filter options for each tab, with ATTENTION_FILTERS. */
const STATUS: Record<Tab, Record<string, [string, Tone]>> = {
  payments: {
    CAPTURED: ['Paid', 'success'], PENDING: ['Waiting for payment', 'muted'], AUTHORIZED: ['Approved, not collected yet', 'warning'],
    FAILED: ['Failed', 'destructive'], REFUNDED: ['Refunded', 'muted'],
  },
  refunds: {
    PENDING: ['Sent, waiting for confirmation', 'warning'], COMPLETED: ['Refunded', 'success'], FAILED: ['Failed', 'destructive'],
  },
  disputes: {
    open: ['Needs an answer', 'destructive'], under_review: ['Bank is reviewing', 'warning'], won: ['Won', 'success'],
    lost: ['Lost', 'destructive'], closed: ['Closed', 'muted'],
  },
  settlements: {
    created: ['Being prepared', 'muted'], processed: ['Sent to bank', 'success'], failed: ['Failed', 'destructive'],
  },
};
const ATTENTION_FILTERS: { payments: Record<RzpPaymentFilter, string>; refunds: Record<RzpRefundFilter, string>; disputes: object; settlements: object } = {
  payments: { EXTRA: 'Extra payments to send back', WRONG_AMOUNT: 'Wrong amount taken', CASH_TOO: 'Paid in cash and online' },
  refunds: { OWED: 'Failed and still owed' },
  disputes: {},
  settlements: {},
};
const EMPTY: Record<Tab, string> = {
  payments: 'No Razorpay payments yet. They appear here as soon as a customer starts paying.',
  refunds: 'No refunds sent through Razorpay yet.',
  disputes: 'No disputes. A dispute is when a customer asks their bank to take a payment back.',
  settlements: 'No settlements yet. Razorpay sends money to the bank in batches, and each batch is listed here.',
};

export function RazorpayConsole({ scope, restaurants = [] }: { scope: Scope; restaurants?: { id: string; name: string }[] }) {
  const [tab, setTab] = useState<Tab>('payments');
  const [status, setStatus] = useState('');
  const [restaurantId, setRestaurantId] = useState('');
  /** Bumped after every recheck or refund, so the cards above the list never show old counts. */
  const [changes, setChanges] = useState(0);
  /** The filter was cleared for the operator, so the new list takes the focus its button had. */
  const [takeFocus, setTakeFocus] = useState(false);
  const tabs = useRef<HTMLDivElement>(null);

  function pick(nextStatus: string, focusList = false) {
    setStatus(nextStatus);
    setTakeFocus(focusList);
  }
  function show(next: Tab, nextStatus = '') {
    setTab(next);
    pick(nextStatus);
    setRestaurantId('');
    requestAnimationFrame(() => tabs.current?.querySelector<HTMLElement>('[role=tab][data-state=active]')?.focus());
  }
  const query = new URLSearchParams({ ...(status && { status }), ...(restaurantId && { restaurantId }) }).toString();
  const url = `/api/${scope}/razorpay/${tab}?${query}`;
  const select = 'mt-1 block h-11 w-full rounded-md border border-input bg-background px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';

  return (
    <div className="space-y-6">
      <Attention scope={scope} show={show} changes={changes} />
      <Tabs ref={tabs} value={tab} onValueChange={(v) => { setTab(v as Tab); pick(''); }}>
        <TabsList className="grid h-auto grid-cols-2 sm:grid-cols-4">
          {TABS.map((t) => <TabsTrigger key={t.id} value={t.id} className="min-h-11">{t.label}</TabsTrigger>)}
        </TabsList>
        <TabsContent value={tab} className="space-y-4">
          <div className="grid gap-3 sm:max-w-2xl sm:grid-cols-2">
            <label className="text-xs font-medium">Status
              <select className={select} value={status} onChange={(e) => pick(e.target.value)}>
                <option value="">All</option>
                {Object.entries(STATUS[tab]).map(([k, [label]]) => <option key={k} value={k}>{label}</option>)}
                {Object.entries(ATTENTION_FILTERS[tab]).map(([k, label]) => <option key={k} value={k}>{label}</option>)}
              </select>
            </label>
            {scope === 'platform' && (
              <label className="text-xs font-medium">Restaurant
                <select className={select} value={restaurantId} onChange={(e) => { setRestaurantId(e.target.value); setTakeFocus(false); }}>
                  <option value="">All restaurants</option>
                  {restaurants.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
                </select>
              </label>
            )}
          </div>
          {tab === 'disputes' && (
            <p className="text-sm text-muted-foreground">
              Answer disputes in Razorpay, signed in to the account that received the money. A missed deadline usually means the money goes back to the customer.{' '}
              <a className="inline-flex min-h-11 items-center gap-1 text-foreground underline underline-offset-4" href="https://dashboard.razorpay.com/app/disputes" target="_blank" rel="noreferrer">Open Razorpay disputes <ExternalLink className="size-3.5" aria-hidden /></a>
            </p>
          )}
          <Rows key={url} tab={tab} url={url} scope={scope} filtered={!!query} takeFocus={takeFocus}
            onChanged={() => setChanges((n) => n + 1)} showAll={status ? () => pick('', true) : undefined} />
        </TabsContent>
      </Tabs>
    </div>
  );
}

function Attention({ scope, show, changes }: { scope: Scope; show: (tab: Tab, status?: string) => void; changes: number }) {
  const [data, setData] = useState<RzpAttention | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(async () => {
    setError(null);
    try {
      setData(await getJson<RzpAttention>(`/api/${scope}/razorpay/attention`));
    } catch (e) {
      setError((e as Error).message);
    }
  }, [scope]);
  useEffect(() => { void load(); }, [load, changes]);

  if (error) return <LoadError message={`We could not check what needs attention. ${error}`} onRetry={load} />;
  if (!data) return <div role="status"><span className="sr-only">Checking what needs attention</span><Skeleton className="h-28 rounded-xl" /></div>;
  return <AttentionSummary data={data} scope={scope} show={show} />;
}

export function AttentionSummary({ data, scope, show }: { data: RzpAttention; scope: Scope; show: (tab: Tab, status?: string) => void }) {
  if (!needsAttention(data)) {
    return (
      <Card><CardContent className="flex items-center gap-3 p-4 text-sm sm:p-5">
        <CheckCircle2 className="size-5 shrink-0 text-success" aria-hidden /> Nothing needs your attention right now.
      </CardContent></Card>
    );
  }
  const items: { n: number; title: string; detail: string; go?: () => void }[] = [
    {
      n: data.openDisputes, title: 'Disputes to answer',
      detail: data.nextDisputeDeadline ? `Next deadline: ${deadline(data.nextDisputeDeadline).text}` : 'Answer in the Razorpay Dashboard',
      go: () => show('disputes', 'open'),
    },
    { n: data.failedRefunds, title: 'Refunds that failed', detail: 'The customer has not received this money', go: () => show('refunds', 'OWED') },
    { n: data.extraCaptures, title: 'Extra payments', detail: 'Paid twice, or paid after cancelling. This money must go back.', go: () => show('payments', 'EXTRA') },
    {
      n: data.amountMismatches, title: 'Wrong amount taken',
      detail: `Razorpay took money that does not match the order, so the order is not paid. Open the payment in the Razorpay Dashboard and refund it there${scope === 'platform' ? ', then press Recheck' : ''}.`,
      go: () => show('payments', 'WRONG_AMOUNT'),
    },
    {
      n: data.paidCashToo, title: 'Paid in cash and online',
      detail: 'The rider took cash and the customer also paid online. Ask the rider and the customer, then return one of the two payments.',
      go: () => show('payments', 'CASH_TOO'),
    },
    {
      n: data.deadLetteredEvents, title: 'Razorpay messages not processed',
      detail: scope === 'platform' ? 'We gave up after several tries. Recheck recent payments and refunds below, then look at System health.' : 'Contact Flavrly support so we can check your payments.',
    },
  ];
  return (
    <section aria-label="Needs attention" className="space-y-2">
      <h2 className="text-sm font-semibold">Needs attention{scope === 'platform' && ', all restaurants'}</h2>
      <ul className="grid gap-3 sm:grid-cols-2">
        {items.filter((i) => i.n > 0).map((i) => (
          <li key={i.title} className="flex flex-col gap-2 rounded-xl border border-destructive/40 bg-destructive/5 p-4">
            <div className="flex items-baseline gap-2"><span className="text-2xl font-bold tabular-nums">{i.n}</span><span className="text-sm font-semibold">{i.title}</span></div>
            <p className="flex-1 text-sm">{i.detail}</p>
            {i.go && <Button variant="outline" className="h-11 self-start" onClick={i.go}>Show them<span className="sr-only">: {i.title}</span></Button>}
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Focus one visible row of the table (or card list on phones), or the list itself when there is no such row. */
function focusRow(list: HTMLElement | null, index: number) {
  const shown = [...(list?.querySelectorAll<HTMLElement>('tbody > tr, ul > li') ?? [])].filter((el) => el.offsetParent !== null);
  const target = shown[index] ?? list;
  if (target && target !== list) target.tabIndex = -1;
  target?.focus();
}

function Rows({ tab, url, scope, filtered, takeFocus, onChanged, showAll }: {
  tab: Tab; url: string; scope: Scope; filtered: boolean; takeFocus: boolean; onChanged: () => void; showAll?: () => void;
}) {
  const [rows, setRows] = useState<RowOf[Tab][] | null>(null);
  const [cursor, setCursor] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [checking, setChecking] = useState<string | null>(null);
  const list = useRef<HTMLDivElement>(null);
  /** Runs once the new rows are on the page; before that there is nothing to focus. */
  const afterRows = useRef<(() => void) | null>(null);
  useEffect(() => { afterRows.current?.(); afterRows.current = null; }, [rows]);

  /** Pages from `after` until `atLeast` rows are read, so a refresh keeps the rows already loaded with Load more. */
  const read = useCallback(async (before: RowOf[Tab][], after: string | null, atLeast: number, focus?: (all: RowOf[Tab][]) => void) => {
    setBusy(true);
    setError(null);
    try {
      const all = [...before];
      let next = after;
      do {
        const page = await getJson<RzpPage<RowOf[Tab]>>(next ? `${url}&cursor=${encodeURIComponent(next)}` : url);
        all.push(...page.rows);
        next = page.nextCursor;
      } while (next && all.length < atLeast);
      afterRows.current = focus ? () => focus(all) : null;
      setRows(all);
      setCursor(next);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }, [url]);

  const open = useCallback((focus: boolean) => read([], null, 0, focus ? () => focusRow(list.current, 0) : undefined), [read]);
  // Only the first render decides about focus: the list is remounted whenever the filter changes.
  const focusOnOpen = useRef(takeFocus);
  useEffect(() => { void open(focusOnOpen.current); }, [open]);

  const more = () => read(rows ?? [], cursor, 0, () => focusRow(list.current, rows?.length ?? 0));

  /** Reload in place. The pressed button may be gone afterwards; then its row takes the focus, or the list. */
  const refresh = (id: string) => read([], null, rows?.length ?? 0, (all) => {
    if (document.activeElement === document.body) focusRow(list.current, all.findIndex((r) => r.id === id));
  });

  async function recheck(id: string) {
    setChecking(id);
    try {
      const r = await getJson<{ state?: string; status?: string }>(`/api/platform/razorpay/${tab}/${encodeURIComponent(id)}/recheck`, { method: 'POST' });
      toast.message(recheckMessage(r.state ?? r.status ?? ''));
      onChanged();
      await refresh(id);
    } catch (e) {
      toast.error('Recheck did not finish', { description: (e as Error).message });
    } finally {
      setChecking(null);
    }
  }

  async function retry(id: string) {
    if (!window.confirm('Send this refund to the customer again? We first check with Razorpay that it was not already paid back.')) return;
    setChecking(id);
    let result = '';
    try {
      result = (await getJson<{ status: string }>(`/api/platform/razorpay/refunds/${encodeURIComponent(id)}/retry`, { method: 'POST' })).status;
      if (result === 'FAILED') toast.error('Razorpay refused the refund again. The reason is in the list.');
      else toast.success(result === 'COMPLETED' ? 'The refund was made.' : 'Refund sent. Waiting for Razorpay to confirm it.');
    } catch (e) {
      toast.error('We cannot confirm this refund was sent', { description: (e as Error).message });
    }
    onChanged();
    // The new attempt has another status, so a status filter would hide it.
    if (result !== 'FAILED' && showAll) return showAll();
    await refresh(id);
    setChecking(null);
  }

  if (!rows) {
    return error ? <LoadError message={error} onRetry={() => open(true)} /> : (
      <div role="status" className="space-y-2"><span className="sr-only">Loading {tab}</span>{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-14 rounded-lg" />)}</div>
    );
  }
  const { columns, rows: tableRows } = table(tab, rows, scope, (id, again) => (
    <BusyButton variant="outline" busy={checking !== null} onClick={() => (again ? retry(id) : recheck(id))}>
      {checking === id ? <Loader2 className="animate-spin motion-reduce:animate-none" /> : <RefreshCw />} {again ? 'Send again' : 'Recheck'}
    </BusyButton>
  ));
  return (
    <div ref={list} tabIndex={-1} role="group" aria-label={TABS.find((t) => t.id === tab)?.label} className="space-y-3" aria-busy={busy}>
      <ResponsiveTable columns={columns} rows={tableRows} emptyState={filtered ? 'Nothing matches this filter.' : EMPTY[tab]} />
      {error && <LoadError message={`The list may be incomplete. ${error}`} onRetry={more} />}
      {cursor && !error && <BusyButton variant="outline" className="w-full sm:w-auto" busy={busy} onClick={more}>{busy && <Loader2 className="animate-spin" />} Load more</BusyButton>}
    </div>
  );
}

export function recheckMessage(result: string): string {
  switch (result) {
    case 'CAPTURED': return 'Razorpay confirms this payment was made.';
    case 'UNPAID': return 'Razorpay confirms no money was taken.';
    case 'COMPLETED': return 'Razorpay confirms this refund was made.';
    case 'FAILED': return 'Razorpay says this refund failed.';
    case 'PENDING': return 'Razorpay is still working on it. Nothing changed.';
    default: return 'Razorpay did not give a clear answer. Nothing changed. Try again later.';
  }
}

const WRAP = 'whitespace-normal break-words';
const MONEY = 'md:text-right tabular-nums';

function badge(tab: Tab, status: string) {
  const [label, tone] = STATUS[tab][status] ?? [status.replace(/_/g, ' '), 'muted' as Tone];
  return <StatusBadge tone={tone}>{label}</StatusBadge>;
}
/** Dates and order codes read as one word, so they never break over two lines. */
const line = (v: string) => <span className="whitespace-nowrap">{v}</span>;
const mono = (v: string | null) => (v ? <span className="break-all font-mono text-xs">{v}</span> : undefined);

/** One table definition per tab. A missing value shows as a dash, never as zero. */
export function table(tab: Tab, data: RowOf[Tab][], scope: Scope, recheck: (id: string, again?: boolean) => React.ReactNode): { columns: RTColumn[]; rows: RTRow[] } {
  const platform = scope === 'platform';
  const order = (code: string | null, name: string) => (
    <span className="block">
      {code === null ? 'No order linked'
        : platform ? <Link className="inline-flex min-h-11 items-center whitespace-nowrap font-mono underline underline-offset-4 md:min-h-0" href={`/platform/orders?q=${encodeURIComponent(code)}&period=all`}>{code}</Link>
        : <span className="whitespace-nowrap font-mono">{code}</span>}
      {platform && <span className="block text-xs font-normal text-muted-foreground">{name}</span>}
    </span>
  );
  const first: RTColumn = { key: 'order', header: 'Order', primary: true };
  const status: RTColumn = { key: 'status', header: 'Status', className: WRAP };
  const amount: RTColumn = { key: 'amount', header: 'Amount', className: MONEY };
  const when: RTColumn = { key: 'when', header: 'Date', className: WRAP };
  const action: RTColumn[] = platform ? [{ key: 'action', header: 'Action', className: '!overflow-visible' }] : [];

  if (tab === 'payments') return {
    columns: [first, status, amount, { key: 'fee', header: 'Razorpay fee', className: MONEY }, { key: 'ref', header: 'Payment ID', className: WRAP }, { key: 'utr', header: 'Bank ref.', className: WRAP }, when, ...action],
    rows: (data as RzpPaymentRow[]).map((p) => {
      const returned = p.refundedPaise >= p.amountPaise;
      return {
        id: p.id,
        className: p.extra && !returned ? 'bg-destructive/5' : '',
        cells: {
          order: order(p.orderCode, p.restaurantName),
          status: (
            <span className="block space-y-1">
              {/* A second payment on a paid order is stored as AUTHORIZED, but the money was collected. */}
              {badge(tab, p.extra && p.status === 'AUTHORIZED' ? 'CAPTURED' : p.status)}
              {p.extra && <span className="block text-xs font-medium">{returned ? 'Extra payment, sent back' : 'Extra payment: must go back to the customer'}</span>}
              {p.error && <span className="block text-xs text-muted-foreground">{p.error}</span>}
            </span>
          ),
          amount: <>{inr(p.amountPaise)}{p.refundedPaise > 0 && <span className="block text-xs text-muted-foreground">{inr(p.refundedPaise)} refunded</span>}</>,
          fee: p.feePaise === null ? undefined : inr(p.feePaise),
          ref: mono(p.gatewayPaymentId),
          utr: mono(p.settlementUtr),
          when: line(whenIst(p.createdAt)),
          action: ['PENDING', 'AUTHORIZED', 'FAILED'].includes(p.status) ? recheck(p.id) : undefined,
        },
      };
    }),
  };
  if (tab === 'refunds') return {
    columns: [first, status, amount, { key: 'ref', header: 'Refund ID', className: WRAP }, { key: 'arn', header: 'Bank ref.', className: WRAP }, when, ...action],
    rows: (data as RzpRefundRow[]).map((r) => ({
      id: r.id,
      cells: {
        order: order(r.orderCode, r.restaurantName),
        status: <span className="block space-y-1">{badge(tab, r.status)}{r.error && <span className="block text-xs text-muted-foreground">{r.error}</span>}</span>,
        amount: inr(r.amountPaise),
        ref: mono(r.gatewayRefundId),
        arn: mono(r.arn),
        when: line(whenIst(r.createdAt)),
        action: r.status === 'COMPLETED' ? undefined : recheck(r.id, r.canRetry),
      },
    })),
  };
  if (tab === 'disputes') return {
    columns: [first, status, { key: 'by', header: 'Answer by', className: WRAP }, amount, { key: 'why', header: 'Reason', className: WRAP }, { key: 'ref', header: 'Dispute ID', className: WRAP }],
    rows: (data as RzpDisputeRow[]).map((d) => {
      const due = deadline(d.respondBy);
      const open = d.status.toLowerCase() === 'open';
      return {
        id: d.id,
        className: open && due.urgent ? 'bg-destructive/5' : '',
        cells: {
          order: order(d.orderCode, d.restaurantName),
          status: <span className="block space-y-1">{badge(tab, d.status.toLowerCase())}<span className="block text-xs text-muted-foreground">{d.phase.replace(/_/g, ' ')}</span></span>,
          by: open ? <span className={due.urgent ? 'font-semibold text-destructive' : ''}>{line(due.date)}{due.left && <span className="block">{due.left}</span>}</span> : undefined,
          amount: inr(d.amountPaise),
          why: d.reasonCode?.replace(/_/g, ' '),
          ref: mono(d.id),
        },
      };
    }),
  };
  return {
    columns: [{ key: 'when', header: 'Date', primary: true }, ...(platform ? [{ key: 'who', header: 'Restaurant', className: WRAP }] : []), status, amount, { key: 'fee', header: 'Fees', className: MONEY }, { key: 'tax', header: 'Tax', className: MONEY }, { key: 'utr', header: 'Bank ref.', className: WRAP }],
    rows: (data as RzpSettlementRow[]).map((s) => ({
      id: s.id,
      cells: {
        when: line(whenIst(s.createdAt)), who: s.restaurantName, status: badge(tab, s.status.toLowerCase()), amount: inr(s.amountPaise),
        fee: inr(s.feesPaise), tax: inr(s.taxPaise), utr: mono(s.utr),
      },
    })),
  };
}
