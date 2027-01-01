'use client';
/**
 * Platform-admin Challenges dashboard — client surface.
 *
 *   <ChallengesClient />  — /platform/challenges (canManage) and, read-only, /admin/challenges
 *     – KPI strip: Active count / Total participants / Rewards this month /
 *       Completion rate
 *     – Tabs: Active / Upcoming / Expired / All
 *     – Type filter
 *     – Per-challenge card with: name, type chip, target, window chip, reward
 *       summary, issued/limit progress bar, "Observe" + "Edit" actions
 *     – "Observe" opens a side drawer that fetches /[id]/progress on demand
 *     – "New challenge" opens the ChallengeEditor dialog
 */
import { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue
} from '@/components/ui/select';
import { EmptyState } from '@/components/ui/empty-state';
import {
  Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle
} from '@/components/ui/dialog';
import {
  Plus, Trophy, Search, Pause, Play, Store, PencilLine, Users, TrendingUp, Gift,
  Eye, Target, Clock, AlertCircle, Award, Wallet
} from 'lucide-react';
import { money, fmtDate } from '@/lib/utils';
import { toast } from 'sonner';
import { reportApiError } from '@/lib/api-error';
import { ChallengeEditor, PAUSE_WARNING } from './challenge-editor';

export type ChallengeType = 'ORDER_COUNT' | 'SPEND_THRESHOLD' | 'CUISINE_VARIETY' | 'WEEKEND_STREAK' | 'FIRST_N_ORDERS';
export type ChallengeWindow = 'LIFETIME' | 'MONTHLY' | 'WEEKLY' | 'CUSTOM';
export type ChallengeRewardType = 'FIXED_OFF' | 'PERCENT_OFF' | 'FREE_DELIVERY';

export type Challenge = {
  id: string;
  name: string;
  description: string | null;
  type: ChallengeType;
  target: number;
  window: ChallengeWindow;
  minOrderValue: string | number | null;
  rewardType: ChallengeRewardType;
  rewardValue: string | number;
  rewardMaxDiscount: string | number | null;
  rewardValidityDays: number;
  validFrom: string;
  validTo: string | null;
  priority: number;
  isActive: boolean;
  perCustomerLimit: number;
  phoneVerifiedOnly: boolean;
  totalLimit: number | null;
  totalIssued: number;
  brandId: string | null;
  restaurantId: string | null;
  restaurant: { name: string } | null;
  brand: { name: string } | null;
  lifecycle: 'active' | 'upcoming' | 'expired';
  /** null: a platform challenge on a restaurant's page, whose totals are not the restaurant's business. */
  counters: {
    totalIssued: number;
    completedCount: number;
    participantCount: number;
  } | null;
};

type TabKey = 'active' | 'upcoming' | 'expired' | 'all';

export const TYPE_LABEL: Record<ChallengeType, string> = {
  ORDER_COUNT: 'Order count',
  SPEND_THRESHOLD: 'Spend threshold',
  CUISINE_VARIETY: 'Different restaurants',
  WEEKEND_STREAK: 'Weekend streak',
  FIRST_N_ORDERS: 'First N orders'
};

export const WINDOW_LABEL: Record<ChallengeWindow, string> = {
  LIFETIME: 'Lifetime',
  MONTHLY: 'Monthly',
  WEEKLY: 'Weekly',
  CUSTOM: 'Custom range'
};

export function ChallengesClient({
  challenges, rewardsThisMonth, canManage = false
}: {
  challenges: Challenge[];
  rewardsThisMonth: number;
  /** The write and progress APIs are super-admin only; a restaurant sees its challenges read-only. */
  canManage?: boolean;
}) {
  const [editing, setEditing] = useState<Partial<Challenge> | null>(null);
  const [observing, setObserving] = useState<Challenge | null>(null);
  const [tab, setTab] = useState<TabKey>('active');
  const [typeFilter, setTypeFilter] = useState<'all' | ChallengeType>('all');
  const [search, setSearch] = useState('');

  const counts = useMemo(() => ({
    active: challenges.filter((c) => c.lifecycle === 'active').length,
    upcoming: challenges.filter((c) => c.lifecycle === 'upcoming').length,
    expired: challenges.filter((c) => c.lifecycle === 'expired').length
  }), [challenges]);

  const totalParticipants = useMemo(
    () => challenges.reduce((s, c) => s + (c.counters?.participantCount ?? 0), 0),
    [challenges]
  );
  const totalCompleted = useMemo(
    () => challenges.reduce((s, c) => s + (c.counters?.completedCount ?? 0), 0),
    [challenges]
  );
  const completionRate = totalParticipants > 0 ? Math.round((totalCompleted / totalParticipants) * 100) : 0;

  const filtered = useMemo(() => {
    return challenges.filter((c) => {
      if (tab !== 'all' && c.lifecycle !== tab) return false;
      if (typeFilter !== 'all' && c.type !== typeFilter) return false;
      if (search.trim()) {
        const q = search.trim().toLowerCase();
        const hay = [c.name, c.description ?? ''].join(' ').toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [challenges, tab, typeFilter, search]);

  const empty = challenges.length === 0;

  return (
    <div className="space-y-6">
      {/* KPI strip */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <Kpi icon={Trophy}     label="Active" value={String(counts.active)} hint="Currently running" tone="success" />
        <Kpi icon={Users}      label="Total participants" value={String(totalParticipants)} hint="Customers in progress" />
        <Kpi icon={Gift}       label="Rewards this month" value={String(rewardsThisMonth)} hint="Issued since the 1st" />
        <Kpi icon={TrendingUp} label="Completion rate" value={`${completionRate}%`} hint="Completed ÷ started" />
      </div>

      {/* Empty hero */}
      {empty && (
        <Card className="border-primary/30 bg-gradient-to-br from-primary/5 to-card">
          <CardContent className="p-6 flex items-start gap-4">
            <div className="grid size-12 place-items-center rounded-full bg-primary/15 text-primary shrink-0">
              <Trophy className="size-6" />
            </div>
            <div className="flex-1">
              <div className="font-semibold">No challenges yet</div>
              <p className="text-sm text-muted-foreground mt-1">
                {canManage
                  ? 'Create your first gamified challenge. Customers who hit the target get a unique coupon code.'
                  : 'The platform team sets challenges up. Any that run at your restaurant appear here.'}
              </p>
              {canManage && <div className="mt-3">
                <Button className="min-h-11" onClick={() => setEditing({ type: 'ORDER_COUNT', window: 'LIFETIME', rewardType: 'FIXED_OFF' })}>
                  <Plus className="size-4" /> New challenge
                </Button>
              </div>}
            </div>
          </CardContent>
        </Card>
      )}

      {/* Tabs + filters */}
      {!empty && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-3">
            <div role="group" aria-label="Show" className="flex flex-wrap items-center gap-1.5">
              <Chip active={tab === 'active'}   onClick={() => setTab('active')}>Active ({counts.active})</Chip>
              <Chip active={tab === 'upcoming'} onClick={() => setTab('upcoming')}>Upcoming ({counts.upcoming})</Chip>
              <Chip active={tab === 'expired'}  onClick={() => setTab('expired')}>Paused or ended ({counts.expired})</Chip>
              <Chip active={tab === 'all'}      onClick={() => setTab('all')}>All ({challenges.length})</Chip>
            </div>
            <div className="w-full sm:w-52">
              <Select value={typeFilter} onValueChange={(v: any) => setTypeFilter(v)}>
                <SelectTrigger className="min-h-11 sm:h-9 sm:min-h-0" aria-label="Challenge type">
                  <SelectValue placeholder="All types" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All types</SelectItem>
                  <SelectItem value="ORDER_COUNT">{TYPE_LABEL.ORDER_COUNT}</SelectItem>
                  <SelectItem value="SPEND_THRESHOLD">{TYPE_LABEL.SPEND_THRESHOLD}</SelectItem>
                  <SelectItem value="CUISINE_VARIETY">{TYPE_LABEL.CUISINE_VARIETY}</SelectItem>
                  <SelectItem value="WEEKEND_STREAK">{TYPE_LABEL.WEEKEND_STREAK}</SelectItem>
                  <SelectItem value="FIRST_N_ORDERS">{TYPE_LABEL.FIRST_N_ORDERS}</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="relative w-full sm:flex-1 sm:w-auto min-w-0 sm:min-w-[180px] max-w-sm">
              <Search className="size-4 absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none" />
              <Input
                className="pl-8 min-h-11 sm:h-9 sm:min-h-0"
                aria-label="Search challenges by name or description"
                placeholder="Search by name or description"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>
            {canManage && <div className="w-full sm:ml-auto sm:w-auto">
              <Button className="min-h-11 w-full sm:min-h-0 sm:w-auto" onClick={() => setEditing({ type: 'ORDER_COUNT', window: 'LIFETIME', rewardType: 'FIXED_OFF' })}>
                <Plus className="size-4" /> New challenge
              </Button>
            </div>}
          </div>
        </div>
      )}

      {/* Card list */}
      {!empty && filtered.length === 0 && (
        <EmptyState
          icon={Search}
          title="No challenges match the current filter"
          description="Try another type or status, or clear the search."
        />
      )}

      {!empty && filtered.length > 0 && (
        <div className="space-y-3">
          {filtered.map((c) => (
            <ChallengeCard
              key={c.id}
              challenge={c}
              canManage={canManage}
              onEdit={() => setEditing(c)}
              onObserve={() => setObserving(c)}
            />
          ))}
        </div>
      )}

      {editing && (
        <ChallengeEditor
          challenge={editing}
          onClose={() => setEditing(null)}
        />
      )}

      {observing && (
        <ObserveDrawer
          challenge={observing}
          onClose={() => setObserving(null)}
        />
      )}
    </div>
  );
}

// ─── Sub-components ────────────────────────────────────────────────────────

function Kpi({
  icon: Icon, label, value, hint, tone
}: { icon: any; label: string; value: string; hint?: string; tone?: 'success' | 'muted' }) {
  const accent =
    tone === 'success' ? 'text-success' :
    tone === 'muted'   ? 'text-muted-foreground' :
    'text-foreground';
  return (
    <Card>
      <CardContent className="p-4">
        <div className="flex items-center gap-2 text-xs text-muted-foreground">
          <Icon className="size-3.5" /> {label}
        </div>
        <div className={`mt-1 text-2xl font-semibold leading-tight tabular-nums ${accent}`}>{value}</div>
        {hint && <div className="text-[11px] text-muted-foreground mt-0.5">{hint}</div>}
      </CardContent>
    </Card>
  );
}

function Chip({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={`min-h-11 rounded-full border px-3 py-1 text-xs sm:min-h-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring font-medium transition-colors ${active ? 'border-primary bg-primary/10 text-primary' : 'hover:bg-accent text-muted-foreground'}`}
    >
      {children}
    </button>
  );
}

function ChallengeCard({
  challenge, canManage, onEdit, onObserve
}: {
  challenge: Challenge;
  canManage: boolean;
  onEdit: () => void;
  onObserve: () => void;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const dim = challenge.lifecycle === 'expired' || !challenge.isActive;

  async function setActive(isActive: boolean) {
    if (!isActive && !confirm(PAUSE_WARNING(challenge.name))) return;
    setBusy(true);
    try {
      const r = await fetch(`/api/admin/challenges/${challenge.id}`, {
        method: isActive ? 'PATCH' : 'DELETE', // DELETE only switches it off, and is audited as such
        headers: { 'Content-Type': 'application/json' },
        body: isActive ? JSON.stringify({ isActive }) : undefined
      });
      if (!r.ok) { await reportApiError(r, isActive ? 'Could not resume the challenge' : 'Could not pause the challenge'); return; }
      toast.success(isActive ? 'Challenge resumed' : 'Challenge paused');
      router.refresh();
    } catch {
      toast.error('No connection. Nothing was changed; try again.');
    } finally {
      setBusy(false);
    }
  }

  const counters = challenge.counters;
  const issued = counters?.totalIssued ?? 0;
  const limit = challenge.totalLimit ?? null;
  const issuedPct = limit ? Math.min(100, Math.round((issued / Math.max(1, limit)) * 100)) : null;

  return (
    <Card className={dim ? 'opacity-70' : ''}>
      <CardContent className="p-4">
        <div className="flex flex-wrap items-start gap-3">
          <div className="min-w-0 flex-1 basis-full space-y-2 sm:basis-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="min-w-0 break-words font-semibold" translate="no">{challenge.name}</h2>
              <LifecycleBadge challenge={challenge} />
              <Badge variant="muted" className="text-[10px]">{TYPE_LABEL[challenge.type]}</Badge>
              <Badge variant="muted" className="text-[10px]">{WINDOW_LABEL[challenge.window]}</Badge>
              {challenge.priority !== 0 && (
                <Badge variant="muted" className="text-[10px]">Priority {challenge.priority}</Badge>
              )}
            </div>
            {challenge.description && (
              <p className="text-xs text-muted-foreground line-clamp-2" translate="no">{challenge.description}</p>
            )}
            <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-1 text-xs">
              <Detail label="Target" value={targetSummary(challenge)} icon={Target} />
              <Detail label="Reward" value={rewardSummary(challenge)} icon={Gift} />
              {counters && <Detail label="Participants" value={`${counters.participantCount} in progress · ${counters.completedCount} completed`} icon={Users} />}
              <Detail
                label="Validity"
                value={
                  fmtDate(challenge.validFrom, { dateStyle: 'medium' }) +
                  (challenge.validTo ? ' → ' + fmtDate(challenge.validTo, { dateStyle: 'medium' }) : ' → no end')
                }
                icon={Clock}
              />
              <Detail
                label="Who pays the reward"
                value={challenge.restaurantId
                  ? 'The restaurant. The code works only there.'
                  : 'Flavrly. The code works at every restaurant, and the restaurant is paid in full.'}
                icon={Wallet}
              />
              {(canManage || !counters) && (
                <Detail
                  label="Runs at"
                  value={challenge.restaurant?.name ?? (challenge.brand ? `${challenge.brand.name} restaurants` : 'All restaurants')}
                  icon={Store}
                />
              )}
            </dl>

            {/* Issued / limit progress bar */}
            {counters && <div className="space-y-1 pt-1">
              <div className="flex items-center justify-between text-[10px] uppercase tracking-wider text-muted-foreground">
                <span>Issued</span>
                <span className="tabular-nums">
                  {issued}{limit ? ` / ${limit}` : ' (no cap)'}
                </span>
              </div>
              <div className="h-1.5 rounded-full bg-muted overflow-hidden">
                <div
                  className="h-full bg-primary transition-all"
                  style={{ width: limit ? `${issuedPct}%` : (issued > 0 ? '100%' : '0%') }}
                />
              </div>
            </div>}
          </div>
          {canManage && <div className="flex w-full flex-wrap gap-2 sm:w-auto sm:flex-col sm:items-stretch [&>button]:min-h-11 [&>button]:flex-1 sm:[&>button]:min-h-0">
            <Button size="sm" variant="outline" onClick={onObserve} aria-label={`Observe ${challenge.name}`}>
              <Eye className="size-3.5" /> Observe
            </Button>
            <Button size="sm" variant="outline" onClick={onEdit} aria-label={`Edit ${challenge.name}`}>
              <PencilLine className="size-3.5" /> Edit
            </Button>
            <Button
              size="sm"
              variant="outline"
              onClick={() => setActive(!challenge.isActive)}
              disabled={busy}
              aria-label={`${challenge.isActive ? 'Pause' : 'Resume'} ${challenge.name}`}
            >
              {challenge.isActive ? <><Pause className="size-3.5" /> Pause</> : <><Play className="size-3.5" /> Resume</>}
            </Button>
          </div>}
        </div>
      </CardContent>
    </Card>
  );
}

function Detail({ label, value, icon: Icon }: { label: string; value: string; icon: any }) {
  return (
    <div className="flex items-start gap-1.5 min-w-0">
      <Icon className="size-3.5 mt-0.5 shrink-0 text-muted-foreground" />
      <div className="min-w-0">
        <dt className="text-[10px] uppercase tracking-wider text-muted-foreground">{label}</dt>
        <dd className="break-words text-foreground">{value}</dd>
      </div>
    </div>
  );
}

function LifecycleBadge({ challenge: { lifecycle, isActive } }: { challenge: Challenge }) {
  if (!isActive)                return <Badge variant="muted" className="text-[10px]">Paused</Badge>;
  if (lifecycle === 'active')   return <Badge variant="success" className="text-[10px]">Active</Badge>;
  if (lifecycle === 'upcoming') return <Badge variant="warning" className="text-[10px]">Upcoming</Badge>;
  return <Badge variant="muted" className="text-[10px]">Ended</Badge>;
}

// ─── Summary helpers ───────────────────────────────────────────────────────

export function targetSummary(c: Challenge): string {
  switch (c.type) {
    case 'ORDER_COUNT':     return `${c.target} delivered orders`;
    case 'SPEND_THRESHOLD': return `${money(c.target)} spent`;
    case 'CUISINE_VARIETY': return `${c.target} different restaurants`;
    case 'WEEKEND_STREAK':  return `${c.target} consecutive weekends`;
    case 'FIRST_N_ORDERS':  return `First ${c.target} orders`;
  }
}

export function rewardSummary(c: Challenge): string {
  const days = `, valid ${c.rewardValidityDays}d`;
  switch (c.rewardType) {
    case 'FIXED_OFF':     return `${money(Number(c.rewardValue))} off${days}`;
    case 'PERCENT_OFF':   {
      const cap = c.rewardMaxDiscount ? `, max ${money(Number(c.rewardMaxDiscount))}` : '';
      return `${Number(c.rewardValue)}% off${cap}${days}`;
    }
    case 'FREE_DELIVERY': return `Free delivery${days}`;
  }
}

// ─── Observe drawer (overlay dialog) ───────────────────────────────────────

function ObserveDrawer({ challenge, onClose }: { challenge: Challenge; onClose: () => void }) {
  const [loading, setLoading] = useState(true);
  const [rows, setRows] = useState<any[]>([]);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      setLoading(true);
      setFailed(false);
      try {
        const r = await fetch(`/api/admin/challenges/${challenge.id}/progress`);
        if (!r.ok) throw new Error(String(r.status));
        const j = await r.json();
        if (!cancelled) setRows(j.progress ?? []);
      } catch {
        if (!cancelled) setFailed(true);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [challenge.id, attempt]);

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="md:max-w-3xl">
        <DialogHeader>
          <DialogTitle>Observe · {challenge.name}</DialogTitle>
          <DialogDescription>The 50 customers whose progress changed most recently.</DialogDescription>
        </DialogHeader>

        {loading && (
          <div role="status" className="py-10 text-center text-sm text-muted-foreground animate-pulse">
            Loading customer progress…
          </div>
        )}

        {!loading && failed && (
          <div role="alert" className="flex flex-col items-center gap-3 rounded-xl border border-destructive/40 bg-destructive/5 p-6 text-center text-sm">
            <span className="flex items-center gap-2 text-destructive"><AlertCircle className="size-4 shrink-0" /> Could not load customer progress.</span>
            <Button className="min-h-11" variant="outline" onClick={() => setAttempt((n) => n + 1)}>Try again</Button>
          </div>
        )}

        {!loading && !failed && rows.length === 0 && (
          <EmptyState
            icon={Award}
            title="No one's started this challenge yet"
            description="As soon as a customer's delivered order matches the rule, a progress row appears here."
          />
        )}

        {!loading && !failed && rows.length > 0 && (
          <div role="region" aria-label="Customer progress" tabIndex={0} className="overflow-x-auto rounded-md border focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
            <table className="w-full text-xs">
              <thead className="bg-muted/40 text-[10px] uppercase tracking-wider text-muted-foreground">
                <tr>
                  <th className="text-left p-2 font-medium">Customer</th>
                  <th className="text-left p-2 font-medium">Progress</th>
                  <th className="text-left p-2 font-medium">Status</th>
                  <th className="text-left p-2 font-medium">Updated</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {rows.map((r) => (
                  <tr key={r.id} className="hover:bg-accent/30">
                    <td className="p-2">
                      <div className="font-medium truncate">{r.userName ?? '—'}</div>
                      <div className="text-[10px] text-muted-foreground">{r.userPhone ?? r.userEmail ?? '—'}</div>
                    </td>
                    <td className="p-2 w-[180px]">
                      <div className="flex items-center gap-2">
                        <div className="flex-1 h-1.5 rounded-full bg-muted overflow-hidden">
                          <div
                            className={`h-full ${r.completed ? 'bg-success' : 'bg-primary'} transition-all`}
                            style={{ width: `${r.percent}%` }}
                          />
                        </div>
                        <span className="tabular-nums text-[11px]">{r.value}/{r.target}</span>
                      </div>
                    </td>
                    <td className="p-2">
                      {r.completed ? (
                        <Badge variant="success" className="text-[10px]">Completed</Badge>
                      ) : (
                        <Badge variant="muted" className="text-[10px]">In progress</Badge>
                      )}
                    </td>
                    <td className="p-2 tabular-nums text-muted-foreground">
                      {fmtDate(r.updatedAt, { dateStyle: 'medium', timeStyle: 'short' })}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        <div className="flex justify-end">
          <Button className="min-h-11" variant="outline" onClick={onClose}>Close</Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
