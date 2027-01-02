import { useState } from 'react';
import { Button } from '@/components/ui';
import { FullPage } from '@/components/shell/gates';
import { Frame } from '@/components/shell/frame';
import { AreaStack } from '@/components/shell/stack';
import { useSession } from '@/lib/session';

export { ErrorBoundary } from '@/components/shell/gates';
/** A pushed screen that is opened by a notification has the tabs behind it. */
export const unstable_settings = { initialRouteName: '(tabs)' };

export default function RestaurantArea() {
  const { me, reload, signOut } = useSession();
  const [busy, setBusy] = useState(false);
  if (me && !me.activeRestaurantId) {
    return (
      <FullPage icon="storefront-outline" title="No restaurant is open for you" body="Your account has no active restaurant now. Ask the Flavrly team to open it.">
        <Button title="Check again" icon="refresh" busy={busy} onPress={() => { setBusy(true); void reload().finally(() => setBusy(false)); }} />
        <Button title="Sign out" kind="plain" onPress={() => void signOut()} />
      </FullPage>
    );
  }
  // Another restaurant: start every screen again, so nothing of the one before stays on a screen.
  return <Frame><AreaStack key={me?.activeRestaurantId} /></Frame>;
}
