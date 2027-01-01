/**
 * Defect 11 — /refunds must match the code: customers cancel only
 * unpaid online orders themselves, a restaurant cancellation is refunded automatically (server/cancel-refund.ts),
 * the wallet is only by choice, and there is no promised bank timeline.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';

const page = readFileSync(path.resolve(__dirname, '../../src/app/(customer)/refunds/page.tsx'), 'utf8');

describe('/refunds policy copy', () => {
  it('promises self-service cancellation only for an unpaid online order, as the cancel route allows', () => {
    expect(readFileSync(path.resolve(__dirname, '../../src/app/api/orders/[id]/cancel/route.ts'), 'utf8')).toMatch(/!canPayNow\(order\)/);
    expect(page).not.toMatch(/cancel from your order screen/i);
    expect(page).toMatch(/cancel an online order that you have not paid yet/);
  });
  it('does not promise a 5–7 day refund timeline', () => {
    expect(page).not.toMatch(/5\s*[–-]\s*7/);
  });
  it('promises an automatic refund only when the restaurant cancels, and the wallet only by choice', () => {
    expect(page).toMatch(/If the restaurant cancels an order you paid for online/);
    expect(page).toMatch(/send the full payment back automatically/);
    expect(page).toMatch(/original payment method\. We credit your \{brand\.name\} wallet instead only\s+if you choose it/);
    expect(page).not.toMatch(/wallet \(default\)/);
  });
});
