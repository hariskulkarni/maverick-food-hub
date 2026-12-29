import { redirect } from 'next/navigation';
import { auth } from '@/server/auth';
import { safeNextPath } from '@/lib/onboarding';
import { NewAddressForm } from './form';

export const metadata = { title: 'Add address' };

export default async function NewAddressPage({ searchParams }: { searchParams: Promise<{ next?: string | string[] }> }) {
  const raw = (await searchParams).next;
  const next = safeNextPath(typeof raw === 'string' ? raw : null);
  const session = await auth();
  if (!session?.user?.id) redirect(`/login?next=${encodeURIComponent(`/profile/addresses/new${next ? `?next=${encodeURIComponent(next)}` : ''}`)}`);
  return (
    <div className="container py-8 max-w-xl">
      <h1 className="display text-2xl font-semibold mb-4">Add address</h1>
      <NewAddressForm next={next ?? '/profile/addresses'} />
    </div>
  );
}
