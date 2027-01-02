/** Connects the alerts to the app: who is signed in, and what a tapped alert opens. Draws nothing. */
import { useEffect } from 'react';
import * as Notifications from 'expo-notifications';
import { forgetAlerts, orderWatch, resumeAlerts, watchRingsFor } from '@/lib/alerts';
import { useLang } from '@/lib/i18n';
import { openLink } from '@/lib/open-link';
import { beforeSignOut, useSession } from '@/lib/session';

Notifications.setNotificationHandler({
  handleNotification: async (n) => {
    const show = !watchRingsFor(n.request.content.data?.kind);
    return { shouldShowBanner: show, shouldShowList: show, shouldPlaySound: show, shouldSetBadge: false };
  },
});

export function AlertsHost() {
  const { me } = useSession();
  const lang = useLang();
  const tapped = Notifications.useLastNotificationResponse();

  useEffect(() => { if (me) resumeAlerts(me); }, [me, lang]);

  useEffect(() => {
    beforeSignOut.add(forgetAlerts);
    const first = orderWatch?.takeOpened();
    if (first) openLink(first);
    const sub = orderWatch?.addListener('onOpen', (e) => openLink(e.path));
    return () => { beforeSignOut.delete(forgetAlerts); sub?.remove(); };
  }, []);

  useEffect(() => {
    const path = tapped?.notification.request.content.data?.path;
    if (typeof path !== 'string') return;
    openLink(path);
    Notifications.clearLastNotificationResponse();
  }, [tapped]);

  return null;
}
