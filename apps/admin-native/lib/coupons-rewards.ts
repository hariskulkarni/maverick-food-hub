/** Challenges and the signup bonus: the rules of the website's forms. Pure; tests of apps/web read this file. */
import { badEnd, num, SOME, text, wrongNumber, wrongs } from './coupons';
import { money } from './format';

export type ChallengeType = 'ORDER_COUNT' | 'SPEND_THRESHOLD' | 'CUISINE_VARIETY' | 'WEEKEND_STREAK' | 'FIRST_N_ORDERS';
export type ChallengeWindow = 'LIFETIME' | 'MONTHLY' | 'WEEKLY' | 'CUSTOM';
export type RewardType = 'FIXED_OFF' | 'PERCENT_OFF' | 'FREE_DELIVERY';
export interface Challenge {
  id: string; name: string; description: string | null; type: ChallengeType; target: number; window: ChallengeWindow; minOrderValue: string | number | null; rewardType: RewardType; rewardValue: string | number; rewardMaxDiscount: string | number | null;
  rewardValidityDays: number; validFrom: string; validTo: string | null; priority: number; isActive: boolean; perCustomerLimit: number; phoneVerifiedOnly: boolean; totalLimit: number | null;
  restaurantId?: string | null; restaurant: { name: string } | null; brand: { name: string } | null; lifecycle: 'active' | 'upcoming' | 'expired';
  /** Null: a challenge of the platform on a restaurant's screen, whose totals are not the restaurant's business. */
  counters: { totalIssued: number; completedCount: number; participantCount: number } | null;
}
export interface Challenges { challenges: Challenge[]; rewardsThisMonth: number }

export const TYPES: { id: ChallengeType; label: string; sub: string; target: string }[] = [
  { id: 'ORDER_COUNT', label: 'Order count', sub: 'Customer completes N delivered orders within the window.', target: 'Orders' },
  { id: 'SPEND_THRESHOLD', label: 'Spend threshold', sub: 'Customer spends ≥ ₹X within the window.', target: 'Amount (₹)' },
  { id: 'CUISINE_VARIETY', label: 'Different restaurants', sub: 'Customer orders from N different restaurants.', target: 'Different restaurants' },
  { id: 'WEEKEND_STREAK', label: 'Weekend streak', sub: 'Customer places ≥1 order on N consecutive weekends.', target: 'Weekends in a row' },
  { id: 'FIRST_N_ORDERS', label: 'First N orders', sub: "Applies to a customer's first N orders, lifetime.", target: 'Orders' },
];
export const WINDOWS: { id: ChallengeWindow; label: string; sub: string }[] = [
  { id: 'LIFETIME', label: 'Lifetime', sub: 'Never resets' }, { id: 'MONTHLY', label: 'Monthly', sub: 'Calendar month' }, { id: 'WEEKLY', label: 'Weekly', sub: 'Calendar week' }, { id: 'CUSTOM', label: 'Custom', sub: 'Fixed start and end' },
];
export const REWARDS: { id: RewardType; label: string; sub: string }[] = [
  { id: 'FIXED_OFF', label: 'Fixed off', sub: 'A fixed amount off the next order.' }, { id: 'PERCENT_OFF', label: 'Percent off', sub: 'A percentage off the next order. You can set the most it takes off.' },
  { id: 'FREE_DELIVERY', label: 'Free delivery', sub: 'No delivery fee on the next order.' },
];
export const typeLabel = (t: ChallengeType) => TYPES.find((x) => x.id === t)?.label ?? t;
export const windowLabel = (w: ChallengeWindow) => WINDOWS.find((x) => x.id === w)?.label ?? w;

export const targetText = (c: Pick<Challenge, 'type' | 'target'>) => ({
  ORDER_COUNT: `${c.target} delivered orders`, SPEND_THRESHOLD: `${money(c.target)} spent`, CUISINE_VARIETY: `${c.target} different restaurants`, WEEKEND_STREAK: `${c.target} consecutive weekends`, FIRST_N_ORDERS: `First ${c.target} orders`,
})[c.type];
export const rewardText = (c: Pick<Challenge, 'rewardType' | 'rewardValue' | 'rewardMaxDiscount'>) =>
  c.rewardType === 'FREE_DELIVERY' ? 'Free delivery' : c.rewardType === 'FIXED_OFF' ? `${money(c.rewardValue)} off` : Number(c.rewardMaxDiscount) ? `${Number(c.rewardValue)}% off (max ${money(c.rewardMaxDiscount)})` : `${Number(c.rewardValue)}% off`;
export const challengeLook = (c: Pick<Challenge, 'isActive' | 'lifecycle'>) =>
  !c.isActive ? ({ label: 'Paused', tone: 'warning' } as const) : c.lifecycle === 'active' ? ({ label: 'Active', tone: 'success' } as const) : c.lifecycle === 'upcoming' ? ({ label: 'Upcoming', tone: 'info' } as const) : ({ label: 'Ended', tone: 'neutral' } as const);
/** Of everybody who started a challenge, how many percent finished it. */
export function completion(all: Challenge[]) {
  const sum = (f: 'participantCount' | 'completedCount') => all.reduce((s, c) => s + (c.counters?.[f] ?? 0), 0);
  const started = sum('participantCount');
  return { started, percent: started ? Math.round((sum('completedCount') / started) * 100) : 0 };
}

export interface ChallengeDraft {
  name: string; description: string; priority: string; active: boolean; type: ChallengeType; target: string; window: ChallengeWindow; min: string; reward: RewardType; value: string; cap: string; days: string;
  from: string | null; to: string | null; perCustomer: string; verified: boolean; total: string;
}
export const challengeDraft = (c?: Challenge, now = new Date()): ChallengeDraft => ({
  name: c?.name ?? '', description: c?.description ?? '', priority: text(c?.priority), active: c?.isActive ?? true, type: c?.type ?? 'ORDER_COUNT', target: String(c?.target ?? 5), window: c?.window ?? 'LIFETIME', min: text(c?.minOrderValue),
  reward: c?.rewardType ?? 'FIXED_OFF', value: c ? text(c.rewardValue) : '100', cap: text(c?.rewardMaxDiscount), days: String(c?.rewardValidityDays ?? 30), from: c?.validFrom ?? now.toISOString(), to: c?.validTo ?? null,
  perCustomer: String(c?.perCustomerLimit ?? 1), verified: c?.phoneVerifiedOnly ?? true, total: text(c?.totalLimit),
});
const MANY = 1_000_000_000;
export const challengeErrors = (d: ChallengeDraft) => wrongs({
  name: d.name.trim().length < 2 && 'Enter a name of at least 2 letters.',
  target: wrongNumber(d.target, 1, 10_000, true),
  min: wrongNumber(d.min, 0, 1_000_000),
  from: !d.from && 'Choose when the challenge starts.',
  to: d.window === 'CUSTOM' && !d.to ? 'Choose when the challenge ends.' : badEnd(d.from, d.to),
  value: d.reward !== 'FREE_DELIVERY' && wrongNumber(d.value, SOME, d.reward === 'PERCENT_OFF' ? 100 : 1_000_000),
  cap: d.reward === 'PERCENT_OFF' && wrongNumber(d.cap, 0, 1_000_000),
  days: wrongNumber(d.days, 1, 365, true),
  perCustomer: wrongNumber(d.perCustomer, 1, MANY, true),
  total: wrongNumber(d.total, 0, MANY, true),
  priority: wrongNumber(d.priority, -1_000_000, 1_000_000, true),
});
export const challengeBody = (d: ChallengeDraft) => ({
  name: d.name.trim(), description: d.description.trim() || null, type: d.type, target: num(d.target), window: d.window, minOrderValue: num(d.min) || null,
  rewardType: d.reward, rewardValue: d.reward === 'FREE_DELIVERY' ? 0 : num(d.value), rewardMaxDiscount: (d.reward === 'PERCENT_OFF' && num(d.cap)) || null, rewardValidityDays: num(d.days),
  validFrom: d.from, validTo: d.to, priority: num(d.priority), isActive: d.active, perCustomerLimit: num(d.perCustomer), phoneVerifiedOnly: d.verified, totalLimit: num(d.total) || null,
});
/** The most that 100 finished challenges can cost; a text when nobody can say. */
export function costText(d: ChallengeDraft) {
  if (d.reward === 'FREE_DELIVERY') return 'Varies with the delivery fee of each order.';
  const each = num(d.reward === 'PERCENT_OFF' ? d.cap : d.value);
  return each > 0 ? `Up to ${money(100 * each)} if 100 customers finish it.` : d.reward === 'PERCENT_OFF' ? 'No limit. Set a max discount to limit the cost.' : 'Enter the reward first.';
}

// ── Signup bonus ────────────────────────────────────────────────────────────
export interface BonusConfig { isActive: boolean; totalAmount: string | number; splitCount: number; perOrderCap: string | number | null; minOrderValue: string | number | null; phoneCheckEnabled: boolean; ipCheckEnabled: boolean; deviceCheckEnabled: boolean; validityDays: number }
export interface Grant { id: string; totalAmount: string | number; usedAmount: string | number; remainingOrders: number; expiresAt: string | null; revokedAt: string | null; createdAt: string; user: { name: string | null; phone: string | null; email: string | null } }
export interface Bonus { config: BonusConfig; stats: { grantsIssued: number; totalCredited: number; totalUsed: number; revokedCount: number; refusedCount: number }; recentGrants: Grant[] }
const paise = (v: number) => Math.round(v * 100) / 100;
const even = (total: number, orders: number) => paise(total / Math.max(1, orders));

export interface BonusDraft { active: boolean; total: string; orders: string; cap: string; min: string; phone: boolean; ip: boolean; days: string }
export const bonusDraft = (c: BonusConfig): BonusDraft => ({
  active: c.isActive, total: text(c.totalAmount), orders: String(c.splitCount),
  // An older save stored the automatic cap as if it had been typed.
  cap: Number(c.perOrderCap) === even(Number(c.totalAmount), c.splitCount) ? '' : text(c.perOrderCap),
  min: text(c.minOrderValue), phone: c.phoneCheckEnabled, ip: c.ipCheckEnabled, days: String(c.validityDays),
});
export const bonusErrors = (d: BonusDraft) => wrongs({
  total: wrongNumber(d.total, SOME, 1_000_000),
  orders: wrongNumber(d.orders, 1, 20, true),
  cap: wrongNumber(d.cap, 0, 1_000_000) ?? (num(d.cap) > num(d.total) && 'The cap per order cannot be more than the total credit.'),
  min: wrongNumber(d.min, 0, 1_000_000),
  days: wrongNumber(d.days, 0, 730, true),
});
/** What one order can take, what a customer can get in all, and what of the credit nobody can reach. */
export function bonusSums(d: BonusDraft) {
  const total = num(d.total) || 0;
  const orders = num(d.orders) || 0;
  const perOrder = num(d.cap) > 0 ? num(d.cap) : even(total, orders);
  const most = Math.min(total, paise(perOrder * orders));
  return { perOrder, orders, most, lost: paise(total - most) };
}
export const bonusBody = (d: BonusDraft, deviceCheckEnabled: boolean) => ({
  isActive: d.active, totalAmount: num(d.total), splitCount: num(d.orders), perOrderCap: num(d.cap) || null, minOrderValue: num(d.min) || null, phoneCheckEnabled: d.phone, ipCheckEnabled: d.ip, deviceCheckEnabled, validityDays: num(d.days),
});
export const grantLook = (g: Grant, now = Date.now()) =>
  g.revokedAt ? ({ label: 'Revoked', tone: 'danger' } as const) : g.expiresAt && new Date(g.expiresAt).getTime() < now ? ({ label: 'Expired', tone: 'neutral' } as const) : g.remainingOrders <= 0 ? ({ label: 'Used up', tone: 'neutral' } as const) : ({ label: 'Active', tone: 'success' } as const);
