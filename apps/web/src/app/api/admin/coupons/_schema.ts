/**
 * Coupon field bounds shared by create + edit (P2-14): a percentage over 100,
 * a negative flat amount or a zero usage limit would either over-discount at
 * checkout or create a coupon nobody can ever redeem.
 */
import { z } from 'zod';

export const couponNumbers = {
  flatOff: z.number().min(0, 'Flat discount can’t be negative').max(100000).nullable().optional(),
  percentOff: z.number().min(0, 'Percent off can’t be negative').max(100, 'Percent off can’t exceed 100').nullable().optional(),
  minOrderAmount: z.number().min(0, 'Minimum order can’t be negative').max(1_000_000).nullable().optional(),
  maxDiscount: z.number().min(0, 'Max discount can’t be negative').max(1_000_000).nullable().optional(),
  usageLimit: z.number().int().min(1, 'Usage limit must be at least 1').max(1_000_000_000).nullable().optional(),
  perUserLimit: z.number().int().min(1, 'Per-customer limit must be at least 1').max(1_000_000_000).optional(),
};

const CODE = /^[A-Z0-9_-]{2,40}$/;
const CODE_MESSAGE = 'Use 2 to 40 letters, numbers, - or _ without spaces.';
const clean = (v: string) => v.trim().toUpperCase();

export const codeText = z.string().transform(clean).refine((v) => CODE.test(v), CODE_MESSAGE);
/** An offer may have no code: empty becomes null. */
export const optionalCode = z.string().nullable().transform((v) => (v && clean(v)) || null).refine((v) => v === null || CODE.test(v), CODE_MESSAGE);

/** A date as text; empty stays empty. Without this an unreadable date reaches the database and answers 500. */
export const dateText = z.string().refine((v) => !v || Math.abs(new Date(v).getTime()) < 4e12, { message: 'Choose a valid date.' });
export const priorityNumber = z.number().int().min(-1_000_000).max(1_000_000);

const PERIOD_MESSAGE = 'The end must be after the start.';
export const periodError = (from: Date, to: Date | null): string | null =>
  to && to <= from ? PERIOD_MESSAGE : null;

/**
 * Coupon codes are globally unique (checkout resolves a code with
 * findUnique({ code })), so a clash may be with ANOTHER restaurant's coupon.
 * Never say whose — one generic message for every clash.
 */
export const CODE_TAKEN = { error: 'That code isn’t available. Try a different code.', reason: 'code_unavailable' } as const;
