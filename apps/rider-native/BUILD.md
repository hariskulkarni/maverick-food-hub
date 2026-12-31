# Flavrly Rider — building & distributing the APK

The rider app is an Expo (React Native) app. During development you run it
with `npx expo run:android` or `npx expo run:ios` on a machine with Android Studio or
Xcode: the map needs native code that Expo Go does not have. To get a real,
installable, standalone **APK** — one a rider downloads — you build it with **EAS Build** (Expo's cloud build service).

---

## One-time setup

### 1. Install the EAS CLI and sign in

```bash
npm install -g eas-cli
eas login        # use your Expo account (free tier is fine)
```

### 2. Link the project

From `apps/rider-native/`:

```bash
eas init
```

This creates an EAS project and writes `extra.eas.projectId` into `app.json`.
That projectId is also what `getExpoPushTokenAsync()` uses, so push
notifications start working in the built app once this is done.

### 3. Maps: nothing to set up

The in-app map is MapLibre with free OpenFreeMap tiles, on Android and iOS. There is
no key and no account. The map and the voice are native code, so **Expo Go cannot
open the map screens**, and an app built before this change needs a new build, not
only an update.

---

## Build the installable APK

```bash
cd "apps/rider-native"
eas build --platform android --profile preview
```

- The `preview` profile (see `eas.json`) produces a **`.apk`** with
  `distribution: internal` — exactly what you want for sideloading and testing.
- The build runs on Expo's servers (~10–20 min). EAS handles the Android
  signing keystore for you and stores it — no manual `keytool`.
- When it finishes, the CLI prints a download URL (also visible at
  `expo.dev` → your project → Builds). Download the `.apk`.

### Install it on a phone

- Transfer the `.apk` via Google Drive / USB / `adb install app.apk`
- On the phone: **Settings → Security → Install unknown apps** → allow your
  file manager
- Tap the APK to install. First launch asks for **location** (live tracking)
  and **camera** (proof-of-delivery) permissions, and registers for push.

---

## Production build (Play Store)

When you're ready to publish:

```bash
eas build --platform android --profile production
```

The `production` profile builds an **`.aab`** (Android App Bundle — the format
Google Play requires) and auto-increments the version code. Then:

```bash
eas submit --platform android --profile production
```

…or upload the `.aab` to the Play Console manually. First release goes through
Internal Testing → Closed → Open → Production.

---

## Pointing at the production domain

`lib/api.ts` uses `https://flavrly.in`. A build profile can point elsewhere with
`EXPO_PUBLIC_API_BASE` (see `eas.json`). Only use `https://` addresses.

---

## What works where

| Feature | Expo Go (dev) | EAS APK (standalone) |
|---|---|---|
| Login, dashboard, pool, delivery flow | ✅ | ✅ |
| GPS streaming | ✅ | ✅ |
| Native map, directions with voice | ❌ (native code) | ✅ (no key) |
| Camera proof-of-delivery | ✅ | ✅ |
| **Remote push notifications** | ❌ (Expo Go dropped this in SDK 53+) | ✅ (after `eas init` sets projectId) |

So Expo Go cannot show the map or receive remote push. Both work in an EAS build.
