/** One price change applied to many menu items. Shared by the bulk route and the screen's preview. */
export type PriceChange = { mode: 'set' | 'add' | 'percent'; value: number; roundTo?: 1 | 5 | 10 };

/** The new price in rupees. May be negative; callers refuse that. */
export function changedPrice(price: number, change: PriceChange): number {
  const { mode, value, roundTo } = change;
  const paise = Math.round(price * 100);
  const exact = mode === 'set' ? value * 100 : mode === 'add' ? paise + value * 100 : (paise * (100 + value)) / 100;
  const step = roundTo ? roundTo * 100 : 1;
  // toPrecision drops float noise (1000.4999999999999 is 1000.5) before the half-up rounding; "+ 0" turns -0 into 0.
  return (Math.round(Number(exact.toPrecision(14)) / step) * step) / 100 + 0;
}
