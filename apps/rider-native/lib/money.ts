/** Rupees as the customer pays them: paise are shown only when there are any. */
export function rupees(value: number | string): string {
  const n = typeof value === 'number' ? value : Number.parseFloat(value);
  if (!Number.isFinite(n)) return '₹0';
  const digits = Math.round(n * 100) % 100 === 0 ? 0 : 2;
  return `₹${n.toLocaleString('en-IN', { minimumFractionDigits: digits, maximumFractionDigits: digits })}`;
}

/** What may stand in an amount box: digits, one point and two more digits. */
export function amountText(typed: string): string {
  const [whole, ...rest] = typed.replace(/[^0-9.]/g, '').split('.');
  return rest.length ? `${whole}.${rest.join('').slice(0, 2)}` : whole;
}
