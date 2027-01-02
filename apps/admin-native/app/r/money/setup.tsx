import { useState } from 'react';
import { View } from 'react-native';
import { Segments, useUnsaved } from '@/components/menu/parts';
import { LiveSetup, NO_KEYS } from '@/components/money/live-setup';
import { Retry } from '@/components/money/parts';
import { TestSetup } from '@/components/money/test-setup';
import { Card, Screen, Skeleton } from '@/components/ui';
import { useSecret } from '@/lib/app-lock';
import type { SetupStatus, TestStatus } from '@/lib/money';
import { useSession } from '@/lib/session';
import { useLoad } from '@/lib/use-load';

export default function RazorpaySetup() {
  const { me } = useSession();
  const live = useLoad<SetupStatus>('/api/admin/razorpay/status');
  const test = useLoad<TestStatus>('/api/admin/razorpay/test');
  const [mode, setMode] = useState<'live' | 'test'>('live');
  /** Only in the memory of this screen: gone when it closes or after saving. */
  const [keys, setKeys] = useState(NO_KEYS);
  useSecret('razorpay');
  useUnsaved(!!(keys.keyId || keys.keySecret || keys.webhookSecret));
  const demo = live.data?.site === 'demo';
  const refresh = () => { void test.reload(); void live.refresh(); };
  return (
    <Screen title="Razorpay setup" back load={{ ...live, refresh }}>
      <Segments label="Razorpay mode" value={mode} onChange={setMode} options={[{ id: 'live', label: demo ? 'Demo orders' : 'Live Mode' }, { id: 'test', label: 'Test Mode' }]} />
      {/* Both stay, so keys typed in one survive a look at the other. */}
      <View style={{ display: mode === 'live' ? 'flex' : 'none' }}>{live.data && me?.activeRestaurantId && <LiveSetup s={live.data} restaurantId={me.activeRestaurantId} keys={keys} setKeys={setKeys} reload={live.reload} />}</View>
      <View style={{ display: mode === 'test' ? 'flex' : 'none' }}>
        {test.data ? <TestSetup s={test.data} reload={test.reload} onLive={demo ? undefined : () => setMode('live')} />
          : test.error ? <Card><Retry text={test.error.message} onPress={() => void test.reload()} /></Card> : <Skeleton />}
      </View>
    </Screen>
  );
}
