/**
 * The platform-wide payment mode. LIVE takes real money. TEST opens every checkout, payment link and refund with the
 * Razorpay test keys of the restaurant, for customers, restaurants and riders alike.
 *
 * The mode only decides what a NEW order becomes. The order keeps it in `Order.isTest`, and its payments, retries and
 * refunds follow the order, never the switch: turning the switch cannot move an open order to other keys.
 * Money reports, payouts, rewards and limits leave out orders with `isTest`.
 */
import { prisma } from '../db';

export type PaymentMode = 'live' | 'test';
const KEY = 'payment-mode';

/** Read from the database every time. A failed read throws: an order must not guess its mode. */
export async function paymentMode(): Promise<PaymentMode> {
  const row = await prisma.siteContent.findUnique({ where: { key: KEY }, select: { data: true } });
  return (row?.data as { mode?: string } | undefined)?.mode === 'test' ? 'test' : 'live';
}
export const inTestMode = async () => (await paymentMode()) === 'test';

/** For banners only: no banner is better than no page. */
export const showTestBanner = () => inTestMode().catch(() => false);

export async function setPaymentMode(mode: PaymentMode, userId: string): Promise<{ before: PaymentMode; changedAt: Date }> {
  const before = await paymentMode();
  const row = await prisma.siteContent.upsert({ where: { key: KEY }, update: { data: { mode }, updatedBy: userId }, create: { key: KEY, data: { mode }, updatedBy: userId } });
  return { before, changedAt: row.updatedAt };
}
