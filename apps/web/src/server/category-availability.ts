/**
 * Category availability resolver.
 *
 * Shared by:
 *   - Customer menu (filters / dims unavailable categories)
 *   - Admin menu manager (status badge: Available now / Off-hours / Disabled)
 *   - Kitchen panel (kitchen still sees the category but tagged as off-hours)
 *   - Cart-add API (server-side guard to reject items from off-hours categories)
 *
 * Design mirrors the existing MenuItemAvailability semantics:
 *   - 0 = Sunday … 6 = Saturday (JS Date.getDay)
 *   - startMin inclusive, endMin exclusive, both in local wall-clock minutes
 *   - A category with `scheduleEnabled = false` is always available when active
 *
 * Pure functions only — no DB access here. Callers pre-load the
 * CategoryAvailability rows alongside Category and pass them in. This keeps
 * the helper easy to unit-test and lets the SSR page batch its DB calls.
 */
import { istClock } from '@/lib/ist-time';

export interface ScheduleRow {
  dayOfWeek: number; // 0..6
  startMin: number;  // 0..1440, inclusive
  endMin: number;    // 0..1440, exclusive
}

export interface CategoryLite {
  id: string;
  name?: string;
  isActive: boolean;
  scheduleEnabled: boolean;
  availabilities: ScheduleRow[];
}

export type AvailabilityReason =
  | 'available'
  | 'disabled'            // admin flipped isActive=false
  | 'no_schedule_rows'    // scheduleEnabled but zero rows configured
  | 'off_hours';          // scheduleEnabled, has rows, but `now` is outside all of them

export interface AvailabilityResult {
  available: boolean;
  reason: AvailabilityReason;
  /** Minutes from `now` until the next window opens. `null` if disabled or no rows. */
  minutesUntilOpen: number | null;
  /** The next window that will open. `null` if disabled or no rows. */
  nextOpensAt: { dayOfWeek: number; startMin: number; endMin: number } | null;
}

const ONE_DAY_MIN = 24 * 60;

/**
 * Resolve whether `category` is orderable at `now`.
 *
 * `now` is injected so tests can pin the clock; callers in app code pass
 * `new Date()`.
 */
export function isCategoryAvailableNow(category: CategoryLite, now: Date = new Date()): AvailabilityResult {
  if (!category.isActive) {
    return { available: false, reason: 'disabled', minutesUntilOpen: null, nextOpensAt: null };
  }
  if (!category.scheduleEnabled) {
    // No schedule = always-on (matches MenuItem semantics)
    return { available: true, reason: 'available', minutesUntilOpen: 0, nextOpensAt: null };
  }
  if (!category.availabilities || category.availabilities.length === 0) {
    return { available: false, reason: 'no_schedule_rows', minutesUntilOpen: null, nextOpensAt: null };
  }

  // P1-14: schedules are IST wall-clock minutes — evaluate in IST, not the process timezone.
  const { dayOfWeek: day, minutes: mins } = istClock(now);

  // Is `now` inside any window today?
  for (const row of category.availabilities) {
    if (row.dayOfWeek === day && mins >= row.startMin && mins < row.endMin) {
      return { available: true, reason: 'available', minutesUntilOpen: 0, nextOpensAt: row };
    }
  }

  // Off-hours: find the next window in the next 7 days. Normalising "minutes
  // from now until the start of (day, startMin)" works by walking days 0..6
  // ahead of today, so a Tuesday-only window seen on Friday returns +4 days.
  let bestMinutes = Infinity;
  let bestRow: ScheduleRow | null = null;
  for (let offset = 0; offset < 7; offset++) {
    const futureDay = (day + offset) % 7;
    for (const row of category.availabilities) {
      if (row.dayOfWeek !== futureDay) continue;
      const dayDelta = offset * ONE_DAY_MIN;
      const startInWeek = row.startMin + dayDelta;
      // Today's rows that have already finished should jump to next week (offset=0 but startMin<=now means already passed)
      if (offset === 0 && row.startMin <= mins) continue;
      const deltaMin = startInWeek - mins;
      if (deltaMin > 0 && deltaMin < bestMinutes) {
        bestMinutes = deltaMin;
        bestRow = row;
      }
    }
  }
  return {
    available: false,
    reason: 'off_hours',
    minutesUntilOpen: bestRow ? bestMinutes : null,
    nextOpensAt: bestRow ?? null
  };
}

/**
 * A dish's own schedule, by the same rules. The dish editor saves a 0–0 row for a day that is off, and promises
 * that all days off means "no schedule": such a dish, like one never scheduled, follows its category.
 */
export function isDishAvailableNow(schedule: ScheduleRow[] | undefined, now: Date = new Date()): AvailabilityResult {
  // Hours that end before they start run past midnight, into the next day.
  const open = (schedule ?? []).flatMap((r) =>
    r.endMin >= r.startMin ? [r] : [{ ...r, endMin: ONE_DAY_MIN }, { ...r, dayOfWeek: (r.dayOfWeek + 1) % 7, startMin: 0 }]
  ).filter((r) => r.endMin > r.startMin);
  return isCategoryAvailableNow({ id: '', isActive: true, scheduleEnabled: open.length > 0, availabilities: open }, now);
}

/** A dish by its category's hours and its own: the category's answer when that is what stops it. */
export function servedAtTime(dish: { availabilities?: ScheduleRow[] }, category: CategoryLite, at: Date): AvailabilityResult {
  const byCategory = isCategoryAvailableNow(category, at);
  return byCategory.available ? isDishAvailableNow(dish.availabilities, at) : byCategory;
}

/** When the food of an order is served: at its scheduled time, else now. Quote, order and phone order all ask for this time. */
export const servingTime = (scheduledFor: Date | null | undefined, now: Date = new Date()): Date =>
  scheduledFor && scheduledFor > now ? scheduledFor : now;

/** What to tell the customer about a dish that is not served at `at`. */
export function notServedMessage(name: string, at: Date, now: Date): string {
  const message = at > now ? `${name} is not served at the chosen time.` : `${name} is not served right now.`;
  return message;
}

/** A combo can be ordered only whole: switched on, two dishes or more (as when it was made), none of them sold out. */
export function isComboOrderable(c: { isAvailable: boolean; items: { menuItem: { isAvailable: boolean } }[] }): boolean {
  return c.isAvailable && c.items.length >= 2 && c.items.every((i) => i.menuItem.isAvailable);
}

/** Sugar over the resolver — returns just the boolean. */
export function categoryOpenNow(category: CategoryLite, now: Date = new Date()): boolean {
  return isCategoryAvailableNow(category, now).available;
}

/**
 * Format the `nextOpensAt` row as a short customer-facing label.
 *
 *   "Opens at 18:00 today"          → today, later
 *   "Opens at 07:00 tomorrow"       → tomorrow
 *   "Opens at 11:00 on Saturday"    → 2-7 days away
 */
export function formatNextOpenLabel(result: AvailabilityResult, now: Date = new Date()): string | null {
  if (!result.nextOpensAt || result.minutesUntilOpen == null) return null;
  const today = istClock(now).dayOfWeek;
  const target = result.nextOpensAt.dayOfWeek;
  const dayDelta = (target - today + 7) % 7;
  const hh = String(Math.floor(result.nextOpensAt.startMin / 60)).padStart(2, '0');
  const mm = String(result.nextOpensAt.startMin % 60).padStart(2, '0');
  const time = `${hh}:${mm}`;
  if (dayDelta === 0) return `Opens at ${time} today`;
  if (dayDelta === 1) return `Opens at ${time} tomorrow`;
  const names = ['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'];
  return `Opens at ${time} on ${names[target]}`;
}

/**
 * Convenience for the menu list. Partition categories into orderable now vs.
 * not, in the same pass — used by the customer page to render two sections
 * (visible up top, "Coming up later" muted further down).
 */
export function partitionByAvailability<T extends CategoryLite>(
  cats: T[],
  now: Date = new Date()
): { orderable: T[]; offHours: T[]; disabled: T[]; results: Map<string, AvailabilityResult> } {
  const orderable: T[] = [];
  const offHours: T[] = [];
  const disabled: T[] = [];
  const results = new Map<string, AvailabilityResult>();
  for (const c of cats) {
    const r = isCategoryAvailableNow(c, now);
    results.set(c.id, r);
    if (r.available) orderable.push(c);
    else if (r.reason === 'disabled') disabled.push(c);
    else offHours.push(c);
  }
  return { orderable, offHours, disabled, results };
}

/** Dishes that have a price. Customers never see the others, and checkout refuses them. The same rule as `hasPrice` in lib/dish-price.ts. */
export const hasPriceWhere = {
  OR: [
    { variants: { some: { price: { gt: 0 } } } },
    {
      variants: { none: {} },
      OR: [
        { price: { gt: 0 } },
        { modifierGroups: { some: { OR: [{ required: true }, { minSelect: { gt: 0 } }], options: { some: { priceDelta: { gt: 0 } } } } } }
      ]
    }
  ]
};

/** Dishes a suggestion may add with one tap: on sale, with a price, and nothing the customer must choose first. */
export const addsInOneTap = {
  isAvailable: true,
  price: { gt: 0 },
  variants: { none: {} },
  modifierGroups: { none: { OR: [{ required: true }, { minSelect: { gt: 0 } }] } }
};
