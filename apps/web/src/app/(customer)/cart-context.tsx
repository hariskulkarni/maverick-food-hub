'use client';

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import { MAX_PER_DISH } from '@/lib/checkout-helpers';
import { forgetPlacedOrder } from '@/lib/placed-order';

export interface CartLine {
  id: string;          // line key — see lineKey(): includes the selection signature so
                       // the same menu item with different size/add-ons forms distinct lines.
  name: string;
  unitPrice: number;
  quantity: number;
  imageUrl?: string | null;
  isVeg?: boolean;
  notes?: string;
  kind: 'item' | 'combo';
  refId: string;       // menuItemId | comboId
  /** The branch this item belongs to. Lets the cart scope offers/coupons to the
   *  correct restaurant in the multi-tenant marketplace (instead of guessing the
   *  oldest active branch). All lines in a single cart share one branch. */
  branchId?: string | null;
  // ── Variant (size) + modifier (add-on) selections ──────────────────────────
  // The server re-prices authoritatively from the IDs below; `unitPrice`,
  // `variantName` and `modifiersSummary` are display-only snapshots.
  selectedVariantId?: string | null;
  selectedModifierOptionIds?: string[];
  /** Display label for the chosen size, e.g. "Full". Null when the item has no variants. */
  variantName?: string | null;
  /** Display label for the chosen add-ons, e.g. "Extra cheese, No onion". */
  modifiersSummary?: string | null;
}

/**
 * Stable, order-independent key for a cart line. Two lines merge only when they
 * reference the same item/combo AND carry an identical selection signature.
 * Modifier option ids are sorted so selection order never affects the key.
 */
export function lineKey(input: {
  kind: 'item' | 'combo';
  refId: string;
  selectedVariantId?: string | null;
  selectedModifierOptionIds?: string[];
}): string {
  const base = input.kind === 'combo' ? `combo:${input.refId}` : input.refId;
  const variant = input.selectedVariantId ?? '';
  const mods = [...(input.selectedModifierOptionIds ?? [])].sort().join(',');
  if (!variant && !mods) return base; // no selections → plain item key (legacy-compatible)
  return `${base}|v=${variant}|m=${mods}`;
}

/** One order goes to one branch: the kitchen of the other one would never see its dishes. */
export const fromElsewhere = (cart: CartLine[], branchId?: string | null) => !!branchId && cart.some((l) => l.branchId && l.branchId !== branchId);

/** The cart with `qty` more of this line, up to the most one order may hold. */
export function withLine(cart: CartLine[], line: Omit<CartLine, 'quantity'>, qty: number): CartLine[] {
  const had = cart.find((l) => l.id === line.id);
  const quantity = Math.min((had?.quantity ?? 0) + qty, MAX_PER_DISH);
  return had ? cart.map((l) => (l === had ? { ...l, quantity } : l)) : [...cart, { ...line, quantity }];
}

interface CartCtx {
  lines: CartLine[];
  /** False when the customer kept the cart they have from another restaurant. */
  add: (line: Omit<CartLine, 'quantity'>, qty?: number) => boolean;
  setQty: (id: string, qty: number) => void;
  remove: (id: string) => void;
  clear: () => void;
  subtotal: number;
  count: number;
  /** The saved cart has been read. Until then an empty cart means nothing. */
  hydrated: boolean;
  /** Note for the kitchen, kept with the cart. */
  note: string;
  setNote: (note: string) => void;
}

const Ctx = createContext<CartCtx | null>(null);

const KEY = 'restaurant.cart.v1';
const NOTE_KEY = 'flavrly_kitchen_note';

/** The code the customer entered, or brought from a poster. Cart and checkout check it with the server on every change. */
export const COUPON_KEY = 'flavrly_coupon';

export function CartProvider({ children }: { children: React.ReactNode }) {
  const [lines, setLines] = useState<CartLine[]>([]);
  const [hydrated, setHydrated] = useState(false);
  const [note, setNote] = useState('');
  // The cart as it is now, also between two changes of one click ("Order again" clears and then adds).
  const now = useRef<CartLine[]>([]);
  const change = useCallback((next: (prev: CartLine[]) => CartLine[]) => {
    now.current = next(now.current);
    setLines(now.current);
    if (!now.current.length) setNote('');
  }, []);

  useEffect(() => {
    try {
      const raw = localStorage.getItem(KEY);
      if (raw) change(() => (JSON.parse(raw) as CartLine[]).map((l) => ({ ...l, quantity: Math.min(l.quantity, MAX_PER_DISH) })));
      setNote(localStorage.getItem(NOTE_KEY) ?? '');
      // A campaign poster opens /r/<restaurant>?code=SAVE20.
      const code = window.location.pathname.startsWith('/r/') && new URLSearchParams(window.location.search).get('code')?.trim();
      if (code && code.length <= 64) localStorage.setItem(COUPON_KEY, code.toUpperCase());
    } catch {}
    setHydrated(true);
  }, [change]);
  useEffect(() => {
    if (hydrated) localStorage.setItem(KEY, JSON.stringify(lines));
  }, [lines, hydrated]);
  useEffect(() => {
    if (hydrated) localStorage.setItem(NOTE_KEY, note);
  }, [note, hydrated]);

  const add: CartCtx['add'] = useCallback((line, qty = 1) => {
    // Always derive the line key from the selection signature so distinct
    // size/add-on combinations of the same item never collapse into one line.
    const id = lineKey(line);
    const normalized: Omit<CartLine, 'quantity'> = { ...line, id };
    if (fromElsewhere(now.current, line.branchId)) {
      if (!window.confirm('Your cart has dishes from another restaurant. Empty it and start a new cart?')) return false;
      change(() => []);
    }
    const had = now.current.find((l) => l.id === id)?.quantity ?? 0;
    if (had + qty > MAX_PER_DISH) toast.info(`You can order at most ${MAX_PER_DISH} of one dish.`);
    change((prev) => withLine(prev, normalized, qty));
    forgetPlacedOrder(); // a new cart is being built
    return true;
  }, [change]);
  const setQty: CartCtx['setQty'] = useCallback((id, qty) => {
    change((prev) => prev.map((l) => (l.id === id ? { ...l, quantity: Math.min(Math.max(1, qty), MAX_PER_DISH) } : l)));
  }, [change]);
  const remove: CartCtx['remove'] = useCallback((id) => {
    change((prev) => prev.filter((l) => l.id !== id));
  }, [change]);
  const clear = useCallback(() => change(() => []), [change]);

  const subtotal = useMemo(() => lines.reduce((s, l) => s + l.unitPrice * l.quantity, 0), [lines]);
  const count = useMemo(() => lines.reduce((s, l) => s + l.quantity, 0), [lines]);

  return <Ctx.Provider value={{ lines, add, setQty, remove, clear, subtotal, count, hydrated, note, setNote }}>{children}</Ctx.Provider>;
}

export function useCart() {
  const v = useContext(Ctx);
  if (!v) throw new Error('useCart used outside CartProvider');
  return v;
}
