/**
 * The recent apps view never shows what is open in the app: orders and phone numbers stay behind the app lock.
 * Android 13 and later can hide just that picture; on older phones the window is marked secure, which also stops screenshots.
 */
const { withMainActivity } = require('expo/config-plugins');

const AFTER = 'super.onCreate(null)';
const CODE = `${AFTER}
    if (android.os.Build.VERSION.SDK_INT >= 33) setRecentsScreenshotEnabled(false)
    else window.addFlags(android.view.WindowManager.LayoutParams.FLAG_SECURE)`;

module.exports = (config) =>
  withMainActivity(config, (c) => {
    const src = c.modResults.contents;
    if (src.includes('setRecentsScreenshotEnabled')) return c;
    if (!src.includes(AFTER)) throw new Error('hide-in-recents: MainActivity has changed, update the plugin');
    c.modResults.contents = src.replace(AFTER, CODE);
    return c;
  });
