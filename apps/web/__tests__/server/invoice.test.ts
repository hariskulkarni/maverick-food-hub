import { describe, expect, it, vi } from 'vitest';
vi.mock('@/server/db', () => ({ prisma: {} }));
import { invoiceContent, type InvoiceOrder } from '@/server/exports';

const branch = { name: 'Test Kitchen', line1: '1 Test Road', city: 'Testpur', state: 'Test State', postalCode: '000000', taxRatePct: 5 };
const order = (over: Partial<InvoiceOrder> = {}, restaurant = { legalName: null as string | null, gstin: null as string | null }, fssaiLicenseNumber: string | null = null): InvoiceOrder => ({
  // 1000 - 100 + 45 + 20 + 40 - 50 - 30 - 25 - 200 = 700
  subtotal: 1000, discountAmount: 100, taxAmount: 45, packagingFee: 20, deliveryFee: 40,
  walletApplied: 50, loyaltyApplied: 30, signupBonusApplied: 25, reservationDepositApplied: 200, total: 700, placedAt: new Date('2026-12-01T06:00:00Z'),
  branch: { ...branch, fssaiLicenseNumber, fssaiExpiresOn: new Date('2026-12-15'), fssaiCheckedOn: null, restaurant }, ...over,
});
const sum = (o: InvoiceOrder) => Math.round(invoiceContent(o).lines.reduce((s, [, n]) => s + n, 0) * 100) / 100;

describe('invoiceContent', () => {
  it('shows every charge and credit, and the lines add up to the total paid', () => {
    const labels = invoiceContent(order()).lines.map(([l]) => l);
    expect(labels).toEqual(['Food subtotal', 'Discount', 'Tax', 'Packing', 'Delivery', 'Wallet', 'Loyalty points', 'Signup bonus', 'Table deposit already paid']);
    expect(sum(order())).toBe(700);
    expect(sum(order({ total: 700.01 }))).toBe(700.01);
  });
  it('without a GSTIN it is never called a tax invoice and shows no invented details', () => {
    const c = invoiceContent(order());
    expect(c.title).toBe('Bill of supply / receipt');
    expect(c.seller).toEqual(['1 Test Road, Testpur, Test State 000000']);
    const o = order();
    expect(invoiceContent({ ...o, branch: { ...o.branch, state: null } }).seller).toEqual(['1 Test Road, Testpur, 000000']);
  });
  it('with a GSTIN: tax invoice, legal name, SAC, FSSAI and a CGST/SGST split that keeps every paisa', () => {
    const c = invoiceContent(order({ taxAmount: 45.01, total: 700.01 }, { legalName: 'Test Foods', gstin: 'TESTGSTIN' }, '10000000000000'));
    expect(c.title).toBe('Tax invoice');
    expect(c.seller.join('\n')).toMatch(/Legal name: Test Foods[\s\S]*GSTIN: TESTGSTIN {3}SAC: 996331[\s\S]*FSSAI licence: 10000000000000/);
    const undated = order({}, undefined, '10000000000000');
    expect(invoiceContent({ ...undated, branch: { ...undated.branch, fssaiExpiresOn: null } }).seller.join()).not.toMatch(/FSSAI/);
    expect(invoiceContent({ ...undated, branch: { ...undated.branch, fssaiExpiresOn: null, fssaiCheckedOn: new Date('2026-12-20') } }).seller.join()).toMatch(/FSSAI/);
    const tax = c.lines.filter(([l]) => /GST/.test(l));
    expect(Math.round(tax.reduce((s, [, n]) => s + n, 0) * 100)).toBe(4501);
    // 45.01 is not 5% of 900, so no rate is claimed.
    expect(tax.map(([l]) => l)).toEqual(['CGST', 'SGST']);
    expect(invoiceContent(order({}, { legalName: null, gstin: 'TESTGSTIN' })).lines.map(([l]) => l)).toContain('CGST (2.5%)');
  });
});
