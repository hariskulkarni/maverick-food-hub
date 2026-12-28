/**
 * Defect 11 — /refunds must match the code: there is no customer self-cancel
 * route, a restaurant cancellation is refunded automatically (server/cancel-refund.ts),
 * the wallet is only by choice, and there is no promised bank timeline.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync, existsSync } from 'node:fs';
import path from 'node:path';

const page = readFileSync(path.resolve(__dirname, '../../src/app/(customer)/refunds/page.tsx'), 'utf8');

describe('/refunds policy copy', () => {
  it('does not promise self-service cancellation (no customer cancel route exists)', () => {
    expect(existsSync(path.resolve(__dirname, '../../src/app/api/orders/[id]/cancel/route.ts'))).toBe(false);
    expect(page).not.toMatch(/cancel from your order screen/i);
    expect(page).toMatch(/no cancel button/i);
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
