// Dynamic Expo config: app.json plus values that must not live in git.
//
// GOOGLE_SERVICES_JSON — path to the Firebase google-services.json for
// com.flavrly.rider. Create it as an EAS *file* environment variable (EAS sets
// the path at build time). Without it Android push does not work at all.
module.exports = ({ config }) => {
  const googleServicesFile = process.env.GOOGLE_SERVICES_JSON;
  if (!googleServicesFile && process.env.EAS_BUILD_PLATFORM === 'android') {
    console.warn('[app.config] GOOGLE_SERVICES_JSON is not set — riders will get NO push notifications from this build.');
  }
  return {
    ...config,
    android: {
      ...config.android,
      ...(googleServicesFile ? { googleServicesFile } : {}),
    },
  };
};
