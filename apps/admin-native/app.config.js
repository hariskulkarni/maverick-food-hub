// Dynamic Expo config: app.json plus values that must not live in git.
//
// GOOGLE_SERVICES_JSON: path to the Firebase google-services.json for com.flavrly.admin. Create it as an EAS *file*
// environment variable. The app builds and works without it, but then gets no push notifications.
module.exports = ({ config }) => {
  const googleServicesFile = process.env.GOOGLE_SERVICES_JSON;
  if (!googleServicesFile && process.env.EAS_BUILD_PLATFORM === 'android') {
    console.warn('[app.config] GOOGLE_SERVICES_JSON is not set: this build gets NO push notifications.');
  }
  return { ...config, android: { ...config.android, ...(googleServicesFile ? { googleServicesFile } : {}) } };
};
