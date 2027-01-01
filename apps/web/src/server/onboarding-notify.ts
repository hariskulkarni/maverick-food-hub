/**
 * Tells the owner what was decided about their application. The status itself is
 * on the Restaurant row, which the owner sees after signing in (admin/layout.tsx).
 * Returns what each channel really did, so the platform team knows when to phone.
 */
import { prisma } from './db';
import { notify } from './notifications';
import { brand } from '@/lib/brand';

export interface ChannelOutcome { to: string; sent: boolean; error?: string }
export interface OwnerNotice { email: ChannelOutcome | null; sms: ChannelOutcome | null }

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export async function notifyOwnerOfDecision(restaurantId: string, decision: 'approved' | 'rejected'): Promise<OwnerNotice> {
  const r = await prisma.restaurant.findUnique({
    where: { id: restaurantId },
    select: { name: true, contactPhone: true, contactEmail: true, rejectedReason: true, owner: { select: { id: true, email: true, phone: true } } },
  });
  if (!r) return { email: null, sms: null };

  const approved = decision === 'approved';
  const link = `${brand.url}/login?mode=admin`;
  const text = approved
    ? `${r.name} is approved on ${brand.name}. Customers see it after you finish the setup guide and press Go live. Sign in: ${link}`
    : `Your application for ${r.name} on ${brand.name} was not approved.${r.rejectedReason ? ` Reason: ${r.rejectedReason}` : ''} Questions: ${brand.supportEmail ?? new URL('/contact', brand.url)}`;
  const common = { template: `restaurant.${decision}`, userId: r.owner.id, meta: { restaurantId } };

  const email = r.owner.email ?? r.contactEmail;
  const phone = r.owner.phone ?? r.contactPhone;
  const [mail, sms] = await Promise.all([
    email ? notify.email({ ...common, to: email, subject: `${r.name}: application ${approved ? 'approved' : 'not approved'}`, body: text, html: `<p>${esc(text)}</p>` }) : null,
    phone
      ? notify.sms({
          ...common,
          to: phone,
          body: approved
            ? `${brand.name}: ${r.name} is approved. Sign in to finish setup: ${link}`
            : `${brand.name}: Your application for ${r.name} was not approved. Sign in to see the reason: ${link}`,
        })
      : null,
  ]);
  return {
    email: email && mail ? { to: email, sent: mail.ok, error: mail.error } : null,
    sms: phone && sms ? { to: phone, sent: sms.ok, error: sms.error } : null,
  };
}
