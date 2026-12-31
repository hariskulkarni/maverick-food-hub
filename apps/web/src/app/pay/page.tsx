import type { Metadata } from 'next';
import { PayClient } from '@/components/phone-orders/pay-client';

// The link in the address is a key to the order: keep the page out of search and the address out of other sites' logs.
export const metadata: Metadata = {
  title: 'Pay for your order',
  description: 'Open this page to see and pay for the order you placed by phone.',
  robots: { index: false, follow: false, nocache: true },
  referrer: 'no-referrer',
};

export default function PayPage() {
  return <PayClient />;
}
