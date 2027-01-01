'use client';

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';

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

/** The most of one line an order accepts (the server refuses more). */
export const MAX_LINE_QTY = 50;

/** One order goes to one restaurant branch: does this dish come from another one than the cart's? */
export function isFromOtherBranch(lines: Pick<CartLine, 'branchId'>[], branchId: string | null | undefined): boolean {
  return !!branchId && lines.some((l) => !!l.branchId && l.branchId !== branchId);
}

interface CartCtx {
  lines: CartLine[];
  /** False when the customer kept the cart they had from another restaurant. */
  add: (line: Omit<CartLine, 'quantity'>, qty?: number) => boolean;
  setQty: (id: string, qty: number) => void;
  remove: (id: string) => void;
  clear: () => void;
  /** Note for the kitchen; kept with the cart so a reload does not lose it. */
  notes: string;
  setNotes: (notes: string) => void;
  subtotal: number;
  count: number;
}

const Ctx = createContext<CartCtx | null>(null);

const KEY = 'restaurant.cart.v1';
const NOTES_KEY = 'restaurant.cart.notes.v1';

export function CartProvider({ children }: { children: React.ReactNode }) {
  const [lines, setLines] = useState<CartLine[]>([]);
  // The newest cart, also between renders: "Reorder" empties it and adds many lines in one go.
  const current = useRef<CartLine[]>([]);
  const [notes, setNotes] = useState('');
  const [hydrated, setHydrated] = useState(false);

  useEffect(() => {
    try {
      const raw = localStorage.getItem(KEY);
      if (raw) setLines((current.current = JSON.parse(raw)));
      setNotes(localStorage.getItem(NOTES_KEY) ?? '');
    } catch {}
    setHydrated(true);
  }, []);
  useEffect(() => {
    if (hydrated) localStorage.setItem(KEY, JSON.stringify(lines));
  }, [lines, hydrated]);
  useEffect(() => {
    if (hydrated) localStorage.setItem(NOTES_KEY, notes);
  }, [notes, hydrated]);

  const write = useCallback((next: CartLine[]) => {
    current.current = next;
    setLines(next);
    if (next.length === 0) setNotes('');
  }, []);

  const add: CartCtx['add'] = useCallback((line, qty = 1) => {
    // Always derive the line key from the selection signature so distinct
    // size/add-on combinations of the same item never collapse into one line.
    const id = lineKey(line);
    const normalized: Omit<CartLine, 'quantity'> = { ...line, id };
    let prev = current.current;
    if (isFromOtherBranch(prev, line.branchId)) {
      if (!window.confirm('Your cart has dishes from another restaurant. Empty it and start a new cart?')) return false;
      prev = [];
      setNotes('');
    }
    const idx = prev.findIndex((l) => l.id === id);
    if (idx >= 0) {
      const next = [...prev];
      next[idx] = { ...next[idx], quantity: Math.min(MAX_LINE_QTY, next[idx].quantity + qty) };
      write(next);
    } else {
      write([...prev, { ...normalized, quantity: Math.min(MAX_LINE_QTY, qty) }]);
    }
    return true;
  }, [write]);
  const setQty: CartCtx['setQty'] = useCallback((id, qty) => {
    write(current.current.map((l) => (l.id === id ? { ...l, quantity: Math.min(MAX_LINE_QTY, Math.max(1, qty)) } : l)));
  }, [write]);
  const remove: CartCtx['remove'] = useCallback((id) => {
    write(current.current.filter((l) => l.id !== id));
  }, [write]);
  const clear = useCallback(() => write([]), [write]);

  const subtotal = useMemo(() => lines.reduce((s, l) => s + l.unitPrice * l.quantity, 0), [lines]);
  const count = useMemo(() => lines.reduce((s, l) => s + l.quantity, 0), [lines]);

  return <Ctx.Provider value={{ lines, add, setQty, remove, clear, notes, setNotes, subtotal, count }}>{children}</Ctx.Provider>;
}

export function useCart() {
  const v = useContext(Ctx);
  if (!v) throw new Error('useCart used outside CartProvider');
  return v;
}
