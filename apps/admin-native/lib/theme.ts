/** Design tokens of Flavrly Admin: the colours of the staff website, light and dark. Use `useTheme()`, never a hex value in a screen. */
import { useColorScheme } from 'react-native';

const light = {
  primary: '#d11a3c', onPrimary: '#ffffff', primarySoft: '#fbe3e7', onPrimarySoft: '#a81230',
  bg: '#fdf9f9', card: '#ffffff', raised: '#ffffff', sunken: '#f6eff1',
  text: '#26121f', muted: '#765f6a', border: '#eee0e4',
  success: '#12805a', successSoft: '#e3f4ec', warning: '#a85b00', warningSoft: '#fff0d9',
  danger: '#c4161c', dangerSoft: '#fdeaec', info: '#1d4ed8', infoSoft: '#e6edff', scrim: 'rgba(38,18,31,0.45)',
};
export type Palette = typeof light;
const dark: Palette = {
  primary: '#ff5a78', onPrimary: '#2b0510', primarySoft: '#43202b', onPrimarySoft: '#ffb9c6',
  bg: '#150c12', card: '#21151d', raised: '#2b1d26', sunken: '#1a1017',
  text: '#f8eef2', muted: '#bda6b0', border: '#3a2933',
  success: '#5fd3a3', successSoft: '#173529', warning: '#ffbe6b', warningSoft: '#3d2a12',
  danger: '#ff8589', dangerSoft: '#43191c', info: '#93b4ff', infoSoft: '#1b2747', scrim: 'rgba(0,0,0,0.6)',
};

export type Tone = 'neutral' | 'primary' | 'success' | 'warning' | 'danger' | 'info';
export const space = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32 } as const;
export const radius = { sm: 10, md: 14, lg: 20, pill: 999 } as const;
/** Smallest size of anything that is pressed. */
export const TOUCH = 48;

export function useTheme() {
  const isDark = useColorScheme() === 'dark';
  const c = isDark ? dark : light;
  const tone = (t: Tone) =>
    t === 'neutral' ? { bg: c.sunken, fg: c.muted }
    : t === 'primary' ? { bg: c.primarySoft, fg: c.onPrimarySoft }
    : { bg: c[`${t}Soft`], fg: c[t] };
  return { c, isDark, tone };
}
