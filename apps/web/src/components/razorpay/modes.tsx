'use client';
import { useState } from 'react';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { RazorpaySetup } from './setup';
import { RazorpayTestMode } from './test-mode';

/** Live keys for customers and test keys for practice, side by side. Neither replaces the other. */
export function RazorpayModes({ restaurantId, scope, demo }: { restaurantId: string; scope: 'admin' | 'platform'; demo: boolean }) {
  const [mode, setMode] = useState('live');
  return (
    <Tabs value={mode} onValueChange={setMode} className="space-y-4">
      <TabsList aria-label="Razorpay mode" className="grid h-auto w-full grid-cols-2 sm:w-96">
        <TabsTrigger value="live" className="min-h-11 whitespace-normal">{demo ? 'Demo orders' : 'Live Mode'}</TabsTrigger>
        <TabsTrigger value="test" className="min-h-11 whitespace-normal">Test Mode</TabsTrigger>
      </TabsList>
      {/* Both stay mounted, so keys typed on one tab survive a look at the other. */}
      <TabsContent value="live" forceMount hidden={mode !== 'live'}><RazorpaySetup restaurantId={restaurantId} scope={scope} /></TabsContent>
      <TabsContent value="test" forceMount hidden={mode !== 'test'}><RazorpayTestMode restaurantId={restaurantId} scope={scope} onGoLive={demo ? undefined : () => setMode('live')} /></TabsContent>
    </Tabs>
  );
}
