/**
 * Demo password gate landing page.
 *
 * Visible only when DEMO_MODE=true (the middleware redirects every visitor
 * here who doesn't yet hold the gate cookie). One shared password unlocks
 * the demo for 24 hours.
 */
import { notFound } from 'next/navigation';
import { Sparkles, Clock } from 'lucide-react';
import { brand } from '@/lib/brand';
import { isDemoMode } from '@/lib/demo';
import { DemoGateForm } from './form';

export const dynamic = 'force-dynamic';

export default function DemoGatePage() {
  if (!isDemoMode()) return notFound();
  return (
    <main className="min-h-dvh grid place-items-center p-6 bg-gradient-to-br from-primary/5 via-background to-secondary/10">
      <div className="w-full max-w-md space-y-6">
        <div className="text-center">
          <div className="inline-grid size-14 place-items-center rounded-2xl bg-primary/10 text-primary mx-auto mb-3">
            <Sparkles className="size-7" />
          </div>
          <h1 className="display text-3xl font-bold">{brand.name} demo</h1>
          <p className="mt-2 text-sm text-muted-foreground">
            Enter the demo password to take a look around.
          </p>
        </div>

        <DemoGateForm />

        <div className="text-xs text-center text-muted-foreground inline-flex items-center gap-1.5 justify-center w-full">
          <Clock className="size-3.5" /> Access lasts 24 hours.
        </div>
      </div>
    </main>
  );
}
