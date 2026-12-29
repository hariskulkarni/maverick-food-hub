import Link from 'next/link';
import { BrandMark } from '@/components/brand-mark';
import { Card, CardContent } from '@/components/ui/card';
import { confirmLinkRestaurant } from '@/server/auth/email-confirmation';
import { ConfirmEmailClient } from './confirm-email-client';

export const metadata = { title: 'Confirm your email', robots: { index: false, follow: false } };

/** Opening the link changes nothing (mail scanners open links); the buttons do. */
export default async function ConfirmEmailPage({ searchParams }: { searchParams: Promise<{ token?: string | string[] }> }) {
  const { token } = await searchParams;
  const raw = typeof token === 'string' ? token : '';
  const restaurant = raw ? await confirmLinkRestaurant(raw) : null;
  return (
    <div className="gradient-hero">
      <div className="container py-6 md:py-10 max-w-md">
        <div className="mb-6">
          <Link href="/" className="inline-flex items-center min-h-11"><BrandMark className="text-base" /></Link>
        </div>
        <h1 className="display mb-6 text-center text-2xl md:text-3xl font-semibold tracking-tight">Is this your application?</h1>
        <Card className="overflow-hidden">
          <CardContent className="p-6">
            <ConfirmEmailClient token={raw} restaurant={restaurant} />
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
