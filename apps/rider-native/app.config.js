// Dynamic Expo config: app.json plus values that must not live in git.
//
// GOOGLE_MAPS_ANDROID_KEY — the Maps SDK for Android key (restricted to
// com.flavrly.rider + the EAS signing SHA-1). Set it as an EAS environment
// variable (expo.dev → project → Environment variables, or
// `eas env:create --name GOOGLE_MAPS_ANDROID_KEY ...`) for the preview and
// production environments. Without it the in-app map shows "map unavailable";
// navigation via the Google Maps app still works.
//
// GOOGLE_SERVICES_JSON — path to the Firebase google-services.json for
// com.flavrly.rider. Create it as an EAS *file* environment variable (EAS sets
// the path at build time). Without it Android push does not work at all.
module.exports = ({ config }) => {
  const googleServicesFile = process.env.GOOGLE_SERVICES_JSON;
  if (!googleServicesFile && process.env.EAS_BUILD_PLATFORM === 'android') {
    console.warn('[app.config] GOOGLE_SERVICES_JSON is not set — riders will get NO push notifications from this build.');
  }
  const key = process.env.GOOGLE_MAPS_ANDROID_KEY || '';
  if (!key && process.env.EAS_BUILD) {
    console.warn('[app.config] GOOGLE_MAPS_ANDROID_KEY is not set — the in-app map will be unavailable in this build.');
  }
  return {
    ...config,
    // lib/maps.ts reads this: opening a Google map without a key closes the app.
    extra: { ...config.extra, androidMapsKey: !!key },
    android: {
      ...config.android,
      ...(googleServicesFile ? { googleServicesFile } : {}),
      config: {
        ...(config.android && config.android.config),
        googleMaps: { apiKey: key },
      },
    },
  };
};
