/** Days and downloads of the report screens, with the rules of the website's ReportRangePicker. Pure: no React, no native code. */
const INDIA_MS = 330 * 60_000;
/** A calendar day in India as 2027-01-31. */
export const dayKey = (at = Date.now()) => new Date(at + INDIA_MS).toISOString().slice(0, 10);
export const addDays = (key: string, n: number) => new Date(Date.parse(`${key}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

export interface Range { from: string; to: string }
export const PRESETS = [{ id: '0', label: 'Today' }, { id: '7', label: '7 days' }, { id: '30', label: '30 days' }, { id: '90', label: '90 days' }];
export const lastDays = (n: number, now?: number): Range => { const to = dayKey(now); return { from: addDays(to, -n), to }; };
/** The server refuses the same ranges. */
export const rangeProblem = ({ from, to }: Range, maxDays = 366): string | null =>
  from > to ? 'The start date is after the end date.' : addDays(from, maxDays) <= to ? `Choose at most ${maxDays} days.` : null;

/** The weeks of a month as day keys, Monday first; empty places are null. `month`: 2027-01. */
export function monthGrid(month: string): (string | null)[][] {
  const first = `${month}-01`;
  const lead = (new Date(`${first}T00:00:00Z`).getUTCDay() + 6) % 7;
  const days: (string | null)[] = Array.from({ length: lead }, () => null);
  for (let d = first; d.startsWith(month); d = addDays(d, 1)) days.push(d);
  while (days.length % 7) days.push(null);
  return Array.from({ length: days.length / 7 }, (_, i) => days.slice(i * 7, i * 7 + 7));
}
/** The month `n` months later (or earlier). */
export const addMonths = (month: string, n: number) => {
  const d = new Date(`${month}-01T00:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() + n);
  return d.toISOString().slice(0, 7);
};

export type FileType = 'csv' | 'xlsx';
export interface Report { slug: string; title: string; description: string }
export const RESTAURANT_REPORTS: Report[] = [
  { slug: 'daily-sales', title: 'Daily sales', description: 'For each day: orders, discounts, net sales, tax, fees, gross sales and refunds.' },
  { slug: 'item-sales', title: 'Item sales', description: 'How many of each dish were sold, and for how much.' },
  { slug: 'cancelled-orders', title: 'Cancelled orders', description: 'Order code, customer, reason, refunded amount.' },
  { slug: 'payment-mode', title: 'Payment mode', description: 'Count and total per payment method.' },
  { slug: 'taxes', title: 'Taxes', description: 'Daily tax collected for the chosen range.' },
  { slug: 'delivery-fees', title: 'Delivery fees', description: 'Daily delivery fee revenue and order counts.' },
  { slug: 'orders', title: 'Orders', description: 'Every order, one per row.' },
];
export const PLATFORM_REPORTS: Report[] = [
  { slug: 'gmv-by-day', title: 'GMV by day', description: 'Daily orders, GMV, commission on delivered orders, delivery fees and rider payouts across all restaurants.' },
  { slug: 'restaurant-sales', title: 'Restaurant sales', description: 'Per-restaurant orders, GMV, commission (same figure as Settlements for these dates), and refund count.' },
  { slug: 'rider-earnings', title: 'Rider earnings', description: 'Per-rider trips and earnings split: base, bonus and total. Old tips are listed separately because they were never charged.' },
  { slug: 'cod-pending', title: 'COD pending', description: 'Pending cash collections per rider, with mismatches and oldest pending age.' },
  { slug: 'payment-mode-split', title: 'Payment mode split', description: 'Counts and totals by payment method (Razorpay, COD, Wallet).' },
  { slug: 'cancellations', title: 'Cancellations', description: 'All cancelled orders with restaurant, customer, reason and refunded amount.' },
  { slug: 'delayed-orders', title: 'Delayed orders', description: 'Orders that exceeded SLA — placed/delivered timestamps plus SLA vs actual minutes.' },
];
/** The list of orders has an address per file type; every other report takes `format`. */
export const reportPath = (base: string, slug: string, { from, to }: Range, type: FileType) =>
  slug === 'orders' ? `${base}/orders.${type}?from=${from}&to=${to}` : `${base}/${slug}?from=${from}&to=${to}&format=${type}`;
export const reportFile = (slug: string, { from, to }: Range, type: FileType) => `flavrly-${slug}-${from}-to-${to}.${type}`;

/** The same spans as the Activity page: today in India, or the last 7 or 30 times 24 hours. */
export const inSpan = (at: string, span: string, now = Date.now()) =>
  span === 'all' || (span === 'today' ? dayKey(Date.parse(at)) === dayKey(now) : Date.parse(at) >= now - Number(span) * 86_400_000);
