/**
 * "Kitchen & KOT" settings: order sounds, the kitchen screen and the printed ticket.
 *
 * Stored under the `kitchen` key of Restaurant.storefrontConfig and edited at
 * /admin/storefront/kitchen. Used by server and browser, so it must stay free of server imports.
 * The defaults are how the kitchen worked before these settings existed; a missing or
 * broken value always falls back to them, so it can never silence an order or break a ticket.
 */

/** 'classic' is the sound the kitchen has always had; the others are made in the browser (lib/audio-cues.ts). */
export const TONES = ['classic', 'bell', 'chime', 'beep', 'alarm'] as const;
export type Tone = (typeof TONES)[number];
/** Seconds between two rings, or 'once'. 3 is how it always was. */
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
/** Turning a sound off is a switch of its own, so the slider can never mute an order by accident. */
export const VOLUME_MIN = 10;

const DEFAULTS = {
  sounds: {
    volume: 100,
    newOrder: { on: true, tone: 'classic' as Tone, repeat: 3 as (typeof REPEATS)[number] },
    cancelled: { on: false, tone: 'beep' as Tone },
    riderArrived: { on: false, tone: 'chime' as Tone },
  },
  screen: {
    textSize: 'M' as (typeof SCREEN_TEXT_SIZES)[number],
    theme: 'light' as (typeof THEMES)[number],
    columns: 'auto' as (typeof COLUMN_CHOICES)[number],
    flashNew: false,
    /** Off: red after 5 min for a new order and 25 min once accepted. On: yellow and red at the minutes below. */
    ageColours: false,
    yellowMin: 10,
    redMin: 15,
    showCustomer: true,
    keepAwake: false,
  },
  ticket: {
    paper: '80' as (typeof PAPERS)[number],
    textSize: 'M' as (typeof TICKET_TEXT_SIZES)[number],
    show: {
      logo: true,
      restaurant: true,
      branch: true,
      orderType: true,
      table: true,
      placedAt: true,
      promisedTime: true,
      customerName: false,
      customerPhone: false,
      payment: false,
      orderNotes: true,
    },
    modifiers: 'bold' as (typeof MODIFIER_STYLES)[number],
    combine: false,
    itemOrder: 'ordered' as (typeof ITEM_ORDERS)[number],
    copies: 1 as (typeof COPIES)[number],
    header: '',
    footer: '',
  },
};

export type KitchenSettings = typeof DEFAULTS;
export type ScreenSettings = KitchenSettings['screen'];
export type TicketSettings = KitchenSettings['ticket'];

const obj = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' ? (v as Record<string, unknown>) : {});
const bool = (v: unknown, d: boolean) => (typeof v === 'boolean' ? v : d);
const pick = <T,>(v: unknown, options: readonly T[], d: T): T => (options.includes(v as T) ? (v as T) : d);
const int = (v: unknown, min: number, max: number, d: number) =>
  typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(min, Math.round(v))) : d;
/** One short line of plain text. */
const line = (v: unknown) => (typeof v === 'string' ? v.replace(/[\p{Cc}\s]+/gu, ' ').trim().slice(0, LINE_MAX).trim() : '');

/** Any stored or posted value as complete, valid settings. Never throws. */
export function parseKitchenSettings(raw: unknown): KitchenSettings {
  const d = DEFAULTS;
  const r = obj(raw);
  const sounds = obj(r.sounds);
  const screen = obj(r.screen);
  const ticket = obj(r.ticket);
  const show = obj(ticket.show);
  const newOrder = obj(sounds.newOrder);
  const sound = (key: 'cancelled' | 'riderArrived') => ({
    on: bool(obj(sounds[key]).on, d.sounds[key].on),
    tone: pick(obj(sounds[key]).tone, TONES, d.sounds[key].tone),
  });
  const yellowMin = int(screen.yellowMin, 1, MINUTES_MAX, d.screen.yellowMin);
  const redMin = int(screen.redMin, 1, MINUTES_MAX, d.screen.redMin);
  const minutes = redMin > yellowMin ? { yellowMin, redMin } : { yellowMin: d.screen.yellowMin, redMin: d.screen.redMin };
  return {
    sounds: {
      volume: int(sounds.volume, VOLUME_MIN, 100, d.sounds.volume),
      newOrder: {
        on: bool(newOrder.on, d.sounds.newOrder.on),
        tone: pick(newOrder.tone, TONES, d.sounds.newOrder.tone),
        repeat: pick(newOrder.repeat, REPEATS, d.sounds.newOrder.repeat),
      },
      cancelled: sound('cancelled'),
      riderArrived: sound('riderArrived'),
    },
    screen: {
      textSize: pick(screen.textSize, SCREEN_TEXT_SIZES, d.screen.textSize),
      theme: pick(screen.theme, THEMES, d.screen.theme),
      columns: pick(screen.columns, COLUMN_CHOICES, d.screen.columns),
      flashNew: bool(screen.flashNew, d.screen.flashNew),
      ageColours: bool(screen.ageColours, d.screen.ageColours),
      ...minutes,
      showCustomer: bool(screen.showCustomer, d.screen.showCustomer),
      keepAwake: bool(screen.keepAwake, d.screen.keepAwake),
    },
    ticket: {
      paper: pick(ticket.paper, PAPERS, d.ticket.paper),
      textSize: pick(ticket.textSize, TICKET_TEXT_SIZES, d.ticket.textSize),
      show: Object.fromEntries(
        Object.entries(d.ticket.show).map(([k, on]) => [k, bool(show[k], on)]),
      ) as TicketSettings['show'],
      modifiers: pick(ticket.modifiers, MODIFIER_STYLES, d.ticket.modifiers),
      combine: bool(ticket.combine, d.ticket.combine),
      itemOrder: pick(ticket.itemOrder, ITEM_ORDERS, d.ticket.itemOrder),
      copies: pick(ticket.copies, COPIES, d.ticket.copies),
      header: line(ticket.header),
      footer: line(ticket.footer),
    },
  };
}

/** The settings inside a stored Restaurant.storefrontConfig. */
export const kitchenSettingsOf = (storefrontConfig: unknown): KitchenSettings => parseKitchenSettings(obj(storefrontConfig).kitchen);

/** Why these settings cannot be saved, in words for the person saving, or null. */
export function kitchenSettingsProblem(raw: unknown): string | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return 'Nothing to save. Reload the page and try again.';
  const s = obj(obj(raw).screen);
  if (typeof s.yellowMin === 'number' && typeof s.redMin === 'number') {
    if (s.redMin <= s.yellowMin) return 'The red time must be longer than the yellow time.';
    if (s.yellowMin < 1 || s.redMin > MINUTES_MAX) return `The yellow and red times must be between 1 and ${MINUTES_MAX} minutes.`;
  }
  return null;
}

/** How late an order card looks. READY orders are waiting for someone else, so they never turn. */
export function orderAge(o: { status: string }, minutes: number, s: ScreenSettings): 'ok' | 'yellow' | 'red' {
  if (o.status !== 'RECEIVED' && o.status !== 'ACCEPTED' && o.status !== 'PREPARING') return 'ok';
  if (!s.ageColours) return minutes > (o.status === 'RECEIVED' ? 5 : 25) ? 'red' : 'ok';
  return minutes >= s.redMin ? 'red' : minutes >= s.yellowMin ? 'yellow' : 'ok';
}
