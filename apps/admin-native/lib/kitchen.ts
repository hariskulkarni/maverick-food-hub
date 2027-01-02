/**
 * "Kitchen and KOT" settings: the choices of the website (apps/web: lib/kitchen-settings.ts) with their words, and the sounds.
 * Pure: tests/unit/admin-app-storefront.test.ts of the website compares the two.
 */
export const TONES = ['classic', 'bell', 'chime', 'beep', 'alarm'] as const;
export type Tone = (typeof TONES)[number];
export const REPEATS = ['once', 3, 5, 10, 15] as const;
export const SCREEN_TEXT_SIZES = ['S', 'M', 'L', 'XL'] as const;
export const THEMES = ['light', 'dark', 'device'] as const;
export const COLUMN_CHOICES = ['auto', 2, 3, 4, 5, 6] as const;
export const PAPERS = ['58', '80', 'A4'] as const;
export const TICKET_TEXT_SIZES = ['S', 'M', 'L'] as const;
export const MODIFIER_STYLES = ['normal', 'bold', 'boxed'] as const;
export const ITEM_ORDERS = ['ordered', 'category'] as const;
export const COPIES = [1, 2, 3] as const;
export const LINE_MAX = 60;
export const MINUTES_MAX = 180;
export const VOLUME_MIN = 10;

export const SHOWN = {
  logo: 'Flavrly logo', restaurant: 'Restaurant name', branch: 'Branch name', orderType: 'Order type (delivery, pickup, dine-in)', table: 'Table', placedAt: 'Time the order was placed',
  promisedTime: 'Promised time (scheduled orders)', customerName: 'Customer name', customerPhone: 'Customer phone', payment: 'How it is paid (never the amount)', orderNotes: 'Order notes',
};
export interface KitchenSettings {
  sounds: { volume: number; newOrder: { on: boolean; tone: Tone; repeat: (typeof REPEATS)[number] }; cancelled: { on: boolean; tone: Tone }; riderArrived: { on: boolean; tone: Tone } };
  screen: {
    textSize: (typeof SCREEN_TEXT_SIZES)[number]; theme: (typeof THEMES)[number]; columns: (typeof COLUMN_CHOICES)[number];
    flashNew: boolean; ageColours: boolean; yellowMin: number; redMin: number; showCustomer: boolean; keepAwake: boolean;
  };
  ticket: {
    paper: (typeof PAPERS)[number]; textSize: (typeof TICKET_TEXT_SIZES)[number]; show: Record<keyof typeof SHOWN, boolean>;
    modifiers: (typeof MODIFIER_STYLES)[number]; combine: boolean; itemOrder: (typeof ITEM_ORDERS)[number]; copies: (typeof COPIES)[number]; header: string; footer: string;
  };
}

/** Why these settings cannot be saved, or null. Empty minutes are NaN. */
export function kitchenProblem({ screen: s }: KitchenSettings): string | null {
  if (!(s.yellowMin >= 1 && s.yellowMin <= MINUTES_MAX && s.redMin >= 1 && s.redMin <= MINUTES_MAX)) return `The yellow and red times must be between 1 and ${MINUTES_MAX} minutes.`;
  return s.redMin <= s.yellowMin ? 'The red time must be longer than the yellow time.' : null;
}

// ── Sounds ──────────────────────────────────────────────────────────────────
/** One note: pitch in Hz, start and length in seconds, loudness, and its shape. The notes of the website's lib/audio-cues.ts. */
type Note = [hz: number, at: number, length: number, loud: number, square?: boolean];
export const NOTES: Record<Exclude<Tone, 'classic'>, Note[]> = {
  bell: [0, 0.45].flatMap((t): Note[] => [[988, t, 0.9, 0.5], [2637, t, 0.5, 0.2]]),
  chime: [[880, 0, 0.18, 0.35], [1108.7, 0.18, 0.18, 0.35], [1318.5, 0.36, 0.32, 0.4]],
  beep: [[1000, 0, 0.14, 0.3, true], [1000, 0.22, 0.14, 0.3, true]],
  alarm: [0, 0.2, 0.4, 0.6].map((t, i): Note => [i % 2 ? 700 : 1400, t, 0.19, 0.4, true]),
};
const RATE = 22_050;
/** The sound as a WAV file: 16 bit, one channel. */
export function wavOf(tone: Exclude<Tone, 'classic'>): Uint8Array {
  const notes = NOTES[tone];
  const count = Math.ceil(Math.max(...notes.map(([, at, length]) => at + length)) * RATE);
  const view = new DataView(new ArrayBuffer(44 + count * 2));
  const text = (at: number, s: string) => [...s].forEach((c, i) => view.setUint8(at + i, c.charCodeAt(0)));
  text(0, 'RIFF'); view.setUint32(4, 36 + count * 2, true); text(8, 'WAVEfmt '); view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 1, true);
  view.setUint32(24, RATE, true); view.setUint32(28, RATE * 2, true); view.setUint16(32, 2, true); view.setUint16(34, 16, true); text(36, 'data'); view.setUint32(40, count * 2, true);
  for (let i = 0; i < count; i++) {
    const t = i / RATE;
    const sum = notes.reduce((n, [hz, at, length, loud, square]) => {
      const x = t - at;
      if (x < 0 || x >= length) return n;
      const wave = Math.sin(2 * Math.PI * hz * x);
      // A quick start and a fade to nothing, without a click.
      return n + (square ? Math.sign(wave) : wave) * loud * Math.min(1, x / 0.01) * Math.exp((-5 * x) / length);
    }, 0);
    view.setInt16(44 + i * 2, Math.round(Math.max(-1, Math.min(1, sum)) * 32_767), true);
  }
  return new Uint8Array(view.buffer);
}
