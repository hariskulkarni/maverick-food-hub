'use client';
import { useState } from 'react';
import Link from 'next/link';
import { Button } from '@/components/ui/button';
import { brand } from '@/lib/brand';

type Result = 'confirmed' | 'released' | 'live' | 'invalid';

export function ConfirmEmailClient({ token, restaurant }: { token: string; restaurant: string | null }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<Result | null>(restaurant ? null : 'invalid');

  async function answer(mine: boolean) {
    setBusy(true);
    setError(null);
    try {
      const r = await fetch('/api/signup/confirm-email', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token, mine }),
      });
      if (r.status === 429) return setError('Too many attempts. Please try again in a few minutes.');
      const d = await r.json().catch(() => null);
      if (!d?.result) return setError('Something went wrong. Please try again.');
      setResult(d.result);
    } catch {
      setError('Network error. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  if (result === 'confirmed') {
    return (
      <div className="space-y-4" role="status">
        <p className="text-sm font-medium">Thank you. Your email is confirmed.</p>
        <Button asChild size="lg" className="w-full"><Link href="/login?mode=admin&next=/admin">See your application</Link></Button>
      </div>
    );
  }
  if (result === 'released') {
    return (
      <div className="space-y-4" role="status">
        <p className="text-sm font-medium">Done. That application is closed and no longer uses your email.</p>
        <Button asChild size="lg" className="w-full"><Link href="/login">Go to sign in</Link></Button>
      </div>
    );
  }
  if (result === 'live') {
    return (
      <p className="text-sm" role="alert">
        This restaurant is already open on {brand.name}.{' '}
        <Link href="/contact?topic=restaurant#message" className="text-primary underline">Send us a message</Link>.
      </p>
    );
  }
  if (result === 'invalid') {
    return (
      <div className="space-y-4" role="alert">
        <p className="text-sm">This link has expired or was already used.</p>
        <p className="text-sm text-muted-foreground">If the application is yours, a password reset by email also confirms your address.</p>
        <Button asChild size="lg" className="w-full"><Link href="/forgot-password">Reset password</Link></Button>
      </div>
    );
  }
  return (
    <div className="space-y-4">
      <p className="text-sm">An application for <strong className="break-words">{restaurant}</strong> was sent to {brand.name} with your email address.</p>
      <p className="text-sm text-muted-foreground">If it is yours, this email belongs to your restaurant account. To order food, sign in with your mobile number.</p>
      <Button size="lg" className="w-full" disabled={busy} onClick={() => answer(true)}>Yes, this is mine</Button>
      <Button size="lg" variant="outline" className="w-full" disabled={busy} onClick={() => answer(false)}>This was not me</Button>
      {error ? <p className="text-sm text-destructive" role="alert">{error}</p> : null}
    </div>
  );
}
