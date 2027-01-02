import Link from 'next/link';
import { loadYoupiAccounts } from '@/server/platform-money';
import { requireSuperAdmin } from '@/server/tenancy';
import { AccountsClient } from './accounts-client';

export const metadata = { title: 'Platform · Flavrly PG receiving accounts' };
export const dynamic = 'force-dynamic';

/** SUPER_ADMIN only: receiving-account onboarding and verification (contract D7). */
export default async function PgReceivingAccountsPage() {
  const session = await requireSuperAdmin();

  const data = await loadYoupiAccounts();

  return (
    <div className="p-4 sm:p-6 space-y-6 max-w-7xl">
      <header>
        <Link href="/platform/youpi" className="text-xs text-primary hover:underline">← Flavrly PG</Link>
        <h1 className="display text-2xl sm:text-3xl font-semibold mt-1">Receiving accounts</h1>
        <p className="text-sm text-muted-foreground mt-1">
          Bind each restaurant to one verified gateway merchant id, UPI ID and bank account. A different super admin must
          verify what you register. The bank account number is never stored, only a fingerprint and the last 4 digits.
        </p>
      </header>
      <AccountsClient currentUserId={session.user.id} {...data} />
    </div>
  );
}
