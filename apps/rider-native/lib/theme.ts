/**
 * Brand design tokens for the Flavrly rider app, the same colours as the staff website and Flavrly Admin.
 * White text is readable on `primary`, `success`, `warning` and `danger`; text and icons in those colours use the
 * `…Text` variant, which is lighter in the dark.
 * shortcut: light or dark is chosen when the app starts; a change in the phone settings shows at the next start.
 */
import { Appearance } from 'react-native';

const light = {
  primary: '#d11a3c',
  primaryDark: '#a81230', // pressed state
  primarySoft: '#fbe3e7', // tinted backgrounds, chips
  primaryText: '#c71839',
  onPrimarySoft: '#a81230',

  bg: '#fff7f8',
  card: '#ffffff', // surfaces, inputs
  text: '#26121f',
  textMuted: '#705a65',
  border: '#eddce2',
  ink: '#26121f', // dark pill behind white text

  success: '#12805a',
  successText: '#0f704e',
  successSoft: '#e3f4ec',
  danger: '#c4161c',
  dangerText: '#c4161c',
  dangerSoft: '#fdeaec',
  warning: '#a85b00',
  warningText: '#945000',
  warningSoft: '#fff0d9',

  white: '#ffffff',
  black: '#000000',
};
const dark: typeof light = {
  ...light,
  primarySoft: '#43202b',
  primaryText: '#ff8097',
  onPrimarySoft: '#ffb9c6',
  bg: '#150c12',
  card: '#21151d',
  text: '#f8eef2',
  textMuted: '#bda6b0',
  border: '#3a2933',
  ink: '#3a2933',
  successText: '#5fd3a3',
  successSoft: '#173529',
  dangerText: '#ff8589',
  dangerSoft: '#43191c',
  warningText: '#ffbe6b',
  warningSoft: '#3d2a12',
};

export const isDark = Appearance.getColorScheme() === 'dark';
export const colors = isDark ? dark : light;

/** Smallest size of anything that is pressed. */
export const TOUCH = 48;

export const spacing = {
  xs: 4,
  sm: 8,
  md: 16,
  lg: 24,
  xl: 32,
  xxl: 48,
} as const;

export const radius = {
  sm: 8,
  md: 14,
  lg: 22,
  pill: 999,
} as const;

export const font = {
  size: {
    xs: 12,
    sm: 14,
    md: 16,
    lg: 20,
    xl: 28,
    xxl: 34,
  },
  weight: {
    regular: '400',
    medium: '500',
    semibold: '600',
    bold: '700',
  },
} as const;

/** Soft elevation used on cards and the primary button. */
export const shadow = {
  card: {
    shadowColor: '#3a2f1f',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.08,
    shadowRadius: 12,
    elevation: 3,
  },
} as const;
