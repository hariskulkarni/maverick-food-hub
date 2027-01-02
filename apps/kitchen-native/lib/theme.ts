/** Design tokens of Flavrly Kitchen, light and dark: green where the other apps are red, because red means "now" here. Use `useTheme()`, never a hex value in a screen. */
import { useColorScheme } from 'react-native';
import type { Tone } from './tone';

const light = {
  primary: '#0b6e67', onPrimary: '#ffffff', primarySoft: '#d8efec', onPrimarySoft: '#07534d',
  bg: '#f1f6f5', card: '#ffffff', raised: '#ffffff', sunken: '#e6eeec',
  text: '#0e1f1d', muted: '#4d6360', border: '#c9d8d5',
  success: '#0f7a45', successSoft: '#dcf3e5', warning: '#8a4b00', warningSoft: '#ffe9bf',
  danger: '#b9141b', dangerSoft: '#fde3e4', info: '#1d4ed8', infoSoft: '#e2eaff', scrim: 'rgba(8,24,22,0.5)',
};
export type Palette = typeof light;
const dark: Palette = {
  primary: '#58d0c5', onPrimary: '#04211e', primarySoft: '#123c38', onPrimarySoft: '#a5ebe3',
  bg: '#0a1211', card: '#15211f', raised: '#1c2b29', sunken: '#0f1a18',
  text: '#f1f8f7', muted: '#a5bab7', border: '#2d413e',
  success: '#62dc98', successSoft: '#12391f', warning: '#ffc56b', warningSoft: '#47300a',
  danger: '#ff8b8f', dangerSoft: '#511a1e', info: '#9bbaff', infoSoft: '#1a2950', scrim: 'rgba(0,0,0,0.65)',
};

export type { Tone };
export const space = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32 } as const;
export const radius = { sm: 10, md: 14, lg: 20, pill: 999 } as const;
/** Smallest size of anything that is pressed, with wet hands; and of the main action of a card. */
export const TOUCH = 56;
export const TOUCH_MAIN = 72;

export function useTheme() {
  const isDark = useColorScheme() === 'dark';
  const c = isDark ? dark : light;
  const tone = (t: Tone) =>
    t === 'neutral' ? { bg: c.sunken, fg: c.muted }
    : t === 'primary' ? { bg: c.primarySoft, fg: c.onPrimarySoft }
    : { bg: c[`${t}Soft`], fg: c[t] };
  return { c, isDark, tone };
}
