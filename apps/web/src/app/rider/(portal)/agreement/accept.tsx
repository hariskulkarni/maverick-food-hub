'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { riderApi } from '../../_lib/api';

export function AcceptAgreement({ version, language, label }: { version: string; language: 'en' | 'te'; label: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  async function accept() {
    setBusy(true);
    try {
      await riderApi('/api/rider/consent', { method: 'POST', body: { kind: 'agreement', version, language } });
      toast.success('Thank you. Your answer is saved.');
      router.refresh();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return <Button className="min-h-11 w-full sm:w-auto" disabled={busy} onClick={accept}>{label}</Button>;
}
