/**
 * Registers this device for push notifications and reports the Expo push token
 * to the backend. Called once from the authenticated app shell.
 *
 * IMPORTANT: remote push was removed from Expo Go in SDK 53+. Even *importing*
 * `expo-notifications` at module scope inside Expo Go throws a console error,
 * so we:
 *   - detect Expo Go via expo-constants and no-op there entirely
 *   - load expo-notifications with a *dynamic* import, so the native module is
 *     never even evaluated while running in Expo Go
 *
 * In a development build or the EAS-built standalone APK this runs normally:
 * ask permission → get the Expo push token → report it to
 * /api/rider/push-token. No code change needed between dev and prod.
 */
import { useEffect } from 'react';
import { Platform } from 'react-native';
import Constants, { ExecutionEnvironment } from 'expo-constants';
import { router } from 'expo-router';
import { api, getAuthToken } from './api';
import { PUSH_TASK } from './background-location';
import { t, useLang } from './i18n';
import { alarm, checkForWork } from './order-watch';
import { pushTarget } from './push-target';
import { lookAtInvitationsNow } from './use-batch-invitations';
import { lookAtPoolNow } from './use-pool-watcher';
import { reportNativeError } from './crash-reporter';

// `storeClient` === running inside the Expo Go app.
const IS_EXPO_GO = Constants.executionEnvironment === ExecutionEnvironment.StoreClient;

/** Opens the screen that a tapped message is about. */
async function openPush(data: Record<string, unknown> | undefined) {
  const target = pushTarget(data?.kind);
  if (!target) return;
  if (target !== 'assigned') return router.navigate(target);
  const list = await api.assignments().catch(() => []);
  const mine = list.find((a) => a.orderId === data?.orderId);
  if (mine) router.push({ pathname: '/delivery/[id]', params: { id: mine.id } });
  else router.navigate('/');
}

/** The open app answers this push itself, with a pop-up or the alarm: then the banner and its sound would be a second one. */
async function handledByApp(data: Record<string, unknown> | undefined): Promise<boolean> {
  if (!alarm) return false;
  if (data?.kind === 'order:new') return lookAtPoolNow();
  if (data?.kind === 'batch:invitation') return lookAtInvitationsNow();
  if (data?.kind !== 'assigned') return false;
  // "Order cancelled" has the same kind and must be shown. Android gives this 3 seconds.
  const rings = checkForWork(getAuthToken(), true);
  const late = new Promise<string[]>((r) => setTimeout(() => r([]), 2000));
  return (await Promise.race([rings, late])).some((id) => id === data.orderId);
}

export function usePushRegistration(enabled: boolean) {
  // Another language: register again, so the server writes the next pushes in it.
  const lang = useLang();
  useEffect(() => {
    // Expo Go can't do remote push — silently skip; this lights up in a real build.
    if (!enabled || IS_EXPO_GO) return;

    let cancelled = false;
    let tapped: { remove: () => void } | undefined;

    (async () => {
      try {
        // Dynamic import: Expo Go never evaluates the native module because we
        // returned above before reaching this line.
        const Notifications = await import('expo-notifications');

        if (cancelled) return;

        // A tap on a message, also the one that started the app. Each opens once.
        let opened = '';
        const open = (r: { notification: { request: { identifier: string; content: { data?: Record<string, unknown> } } } }) => {
          const { identifier, content } = r.notification.request;
          Notifications.clearLastNotificationResponse();
          if (identifier === opened) return;
          opened = identifier;
          void openPush(content.data);
        };
        tapped = Notifications.addNotificationResponseReceivedListener(open);
        const first = Notifications.getLastNotificationResponse();
        if (first) open(first);

        // Foreground handler — show the banner, play the sound, set the badge.
        // This is what makes pings register even when the app is open.
        Notifications.setNotificationHandler({
          handleNotification: async (n) => {
            const show = !(await handledByApp(n.request.content.data));
            return { shouldShowBanner: show, shouldShowList: show, shouldPlaySound: show, shouldSetBadge: true };
          },
        });
        // The alarm part: its language and channels, the shortcuts of the app icon, and a look at the server when a push arrives.
        alarm?.setLang(lang);
        if (alarm) await Notifications.registerTaskAsync(PUSH_TASK).catch(() => {});

        // Android needs a channel for heads-up display of incoming pings, and
        // Android 13+ only shows the permission prompt once a channel exists.
        // The native part makes one channel for each sound the rider can choose. An app without it has two:
        //   - 'orders' at MAX importance → heads-up + sound + vibration, the
        //     loud "new delivery!" channel. Cannot be silenced by the user
        //     short of disabling notifications for the app entirely.
        //   - 'messages' at HIGH importance → admin/super-admin chat pings.
        if (Platform.OS === 'android' && !alarm) {
          await Notifications.setNotificationChannelAsync('orders', {
            name: t('New Orders'),
            importance: Notifications.AndroidImportance.MAX,
            vibrationPattern: [0, 250, 250, 250],
            lightColor: '#FF6B35',
            sound: 'default',
            bypassDnd: false,
          });
          await Notifications.setNotificationChannelAsync('messages', {
            name: t('Messages'),
            importance: Notifications.AndroidImportance.HIGH,
            sound: 'default',
          });
        }

        const existing = await Notifications.getPermissionsAsync();
        let status = existing.status;
        if (status !== 'granted') {
          const requested = await Notifications.requestPermissionsAsync();
          status = requested.status;
        }
        if (status !== 'granted' || cancelled) return;

        const tokenResponse = await Notifications.getExpoPushTokenAsync({
          projectId: Constants.expoConfig?.extra?.eas?.projectId,
        });
        if (cancelled) return;
        await api.registerPushToken(tokenResponse.data, lang);
      } catch (e) {
        // Never block the app on push, but do report it: a build without its
        // Firebase file fails exactly here and riders would silently get no orders.
        reportNativeError(e, 'native', 'push-registration');
      }
    })();

    return () => {
      cancelled = true;
      tapped?.remove();
    };
  }, [enabled, lang]);
}
