import { z } from 'zod';
import { periodError } from '../coupons/_schema';

export const ScheduleRow = z.object({
  dayOfWeek: z.number().int().min(0).max(6),
  startMin: z.number().int().min(0).max(1440),
  endMin: z.number().int().min(0).max(1440)
}).refine((r) => r.startMin < r.endMin, { message: 'The end time must be after the start time.' });

type OfferInput = {
  type: string; code: string | null; autoApply: boolean; isActive: boolean;
  percentOff: unknown; flatOff: unknown; rewardConfig: unknown;
  validFrom: Date; validTo: Date | null;
};

const MESSAGES = {
  percent: 'Enter how many percent off customers get.',
  flat: 'Enter how many rupees off customers get.',
  bogoDishes: 'Choose the dishes or categories customers must buy and get.',
  bogoDiscount: 'Enter the discount on the dishes customers get.',
  comboDishes: 'A combo needs at least two dishes.',
  comboPrice: 'Enter the combo price.',
  freeDish: 'Choose the dish customers get for free.',
  freeFrom: 'Enter the cart amount from which the dish is free.',
  anyOff: 'Enter a percentage or an amount off.',
  noWay: 'Add a promo code or switch on Auto-apply. Without one of them no customer can use this offer.',
};

const some = (v: unknown) => Array.isArray(v) && v.some(Boolean);

function rewardError(o: OfferInput): string | null {
  const cfg = (o.rewardConfig ?? {}) as Record<string, any>;
  if (cfg.freeDelivery) return null;
  const percent = Number(o.percentOff ?? 0) > 0;
  const flat = Number(o.flatOff ?? 0) > 0;
  switch (o.type) {
    case 'PERCENTAGE': return percent ? null : MESSAGES.percent;
    case 'FIXED': return flat ? null : MESSAGES.flat;
    case 'BUY_X_GET_Y': {
      const lacks = (side: 'buy' | 'get') =>
        (cfg[`${side}Scope`] === 'ITEMS' && !some(cfg[`${side}ItemIds`])) || (cfg[`${side}Scope`] === 'CATEGORY' && !some(cfg[`${side}CategoryIds`]));
      if (lacks('buy') || lacks('get')) return MESSAGES.bogoDishes;
      return cfg.getDiscountType !== 'FIXED_PRICE' && Number(cfg.getDiscountValue ?? cfg.getDiscountPct ?? 100) <= 0 ? MESSAGES.bogoDiscount : null;
    }
    case 'COMBO_DISCOUNT': {
      const units = (Array.isArray(cfg.items) ? cfg.items : []).reduce((s: number, i: any) => s + (i?.id ? Number(i.qty ?? 1) : 0), 0);
      if (units < 2) return MESSAGES.comboDishes;
      return Number(cfg.comboPrice ?? 0) > 0 ? null : MESSAGES.comboPrice;
    }
    case 'FREE_ITEM_ABOVE':
      if (!cfg.itemId) return MESSAGES.freeDish;
      return Number(cfg.threshold ?? 0) > 0 ? null : MESSAGES.freeFrom;
    default: return percent || flat ? null : MESSAGES.anyOff;
  }
}

/** Why an active offer could never help a customer, or null. An offer that is switched off may be incomplete. */
export function offerError(o: OfferInput): string | null {
  if (!o.isActive) return null;
  return rewardError(o)
    ?? (o.code || o.autoApply ? null : MESSAGES.noWay)
    ?? periodError(o.validFrom, o.validTo);
}
