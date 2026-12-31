/**
 * Turn-by-turn logic with no phone parts: where the rider is on the line, when
 * they have left it, what to say and when. Tested in
 * apps/web/__tests__/lib/rider-guidance.test.ts, so import nothing native here.
 */
import { haversineKm, estimateEtaMinutes, type LatLng } from './geo';
import { decodePolyline, type RoutePlan, type RouteStep } from './route';

export interface Fix extends LatLng {
  /** Reported error in metres, when the phone gives one. */
  accuracy?: number;
  /** Direction of travel in degrees from north, only while really moving. */
  heading?: number;
  speedKph?: number;
}

/** Further than this from the line counts as off the route. */
export const OFF_ROUTE_M = 60;
/** This many good fixes in a row off the line asks for a new route. */
export const OFF_ROUTE_FIXES = 3;
/** Wait this long for an answer, and after an estimate, before asking for a route again. */
export const REROUTE_EVERY_MS = 60_000;
/** The wait after a road route, or after a request that found no signal. */
export const REROUTE_SOON_MS = 15_000;
/** A fix with a larger error than this says nothing about leaving the road. */
const GOOD_FIX_M = 35;
/** A fix with a larger error than this is of no use for guidance. */
export const USABLE_FIX_M = 100;
/** Before the first road and after the last one the rider may be this far from the line: a colony, a mall, a pin off the road. */
const LOOSE_M = 300;
/** Of two passes next to each other, the one in the direction of travel wins unless it is this much further away. */
const AGAINST_M = 40;
/** This close to the pin, the rider is at the stop. */
const AT_STOP_M = 75;
const FAR_M = 200;
const NEAR_M = 45;

/** A road route ready to follow. */
export interface Track {
  line: LatLng[];
  /** Metres from the start of the line to each of its points. */
  cum: number[];
  totalM: number;
  durationMin: number;
  steps: RouteStep[];
}

export interface Progress {
  track: Track;
  alongM: number;
  offM: number;
  /** Good fixes in a row that were off the line. */
  offCount: number;
  /** The rider has been on the line since this route came. */
  joined: boolean;
  remainingM: number;
  /** The next thing to do, and how far away it is. */
  step: RouteStep | null;
  stepIndex: number;
  toStepM: number;
}

/** Null for an estimate: there is no road line to follow. */
export function toTrack(plan: RoutePlan): Track | null {
  const best = plan.routes[0];
  if (plan.source !== 'road' || !best?.polyline) return null;
  const line = decodePolyline(best.polyline);
  if (line.length < 2) return null;
  const cum = [0];
  for (let i = 1; i < line.length; i++) cum.push(cum[i - 1] + haversineKm(line[i - 1], line[i]) * 1000);
  return { line, cum, totalM: cum[cum.length - 1], durationMin: best.durationMin, steps: best.steps };
}

interface Hit {
  alongM: number;
  offM: number;
  /** The rider is moving the opposite way here. */
  against: boolean;
}

/** Nearest point of the line between two distances along it, best in the rider's direction of travel. */
function nearest(track: Track, p: Fix, fromM: number, toM: number): Hit | null {
  const mPerLat = 111_195;
  const mPerLng = mPerLat * Math.cos((p.lat * Math.PI) / 180);
  const score = (h: Hit) => h.offM + (h.against ? AGAINST_M : 0);
  let best: Hit | null = null;
  for (let i = 1; i < track.line.length; i++) {
    if (track.cum[i] < fromM || track.cum[i - 1] > toM) continue;
    const a = track.line[i - 1];
    const b = track.line[i];
    const ax = (a.lng - p.lng) * mPerLng;
    const ay = (a.lat - p.lat) * mPerLat;
    const dx = (b.lng - a.lng) * mPerLng;
    const dy = (b.lat - a.lat) * mPerLat;
    const len2 = dx * dx + dy * dy;
    const t = len2 ? Math.min(1, Math.max(0, -(ax * dx + ay * dy) / len2)) : 0;
    const offM = Math.hypot(ax + t * dx, ay + t * dy);
    const turn = p.heading == null || !len2 ? 0 : Math.abs(((Math.atan2(dx, dy) * 180) / Math.PI - p.heading + 540) % 360 - 180);
    const hit = { offM, against: turn > 120, alongM: track.cum[i - 1] + t * (track.cum[i] - track.cum[i - 1]) };
    if (!best || score(hit) < score(best)) best = hit;
  }
  return best;
}

/** Move along the route with a new position. */
export function advance(prev: Progress | null, track: Track, fix: Fix): Progress {
  const last = prev?.track === track ? prev : null;
  const good = fix.accuracy == null || fix.accuracy <= GOOD_FIX_M;
  // Look just ahead first, so a road used twice does not make the rider jump to the other pass.
  const from = last?.alongM ?? 0;
  let hit = nearest(track, fix, from - 50, from + 400);
  const onLine = !!hit && hit.offM <= OFF_ROUTE_M && !hit.against;
  // A weak position may move the rider on along the line, but not off it.
  if (last && !good && (!onLine || fix.accuracy! > USABLE_FIX_M)) return last;
  if (!onLine) hit = nearest(track, fix, 0, Infinity);
  const { alongM, offM, against } = hit!;
  const ended = !!last && last.remainingM <= NEAR_M;
  const joined = !!last?.joined || offM <= OFF_ROUTE_M;
  const off = offM > (joined && !ended ? OFF_ROUTE_M : LOOSE_M) || (against && !ended);
  const at = (s: RouteStep) => track.cum[Math.min(s.at, track.cum.length - 1)];
  let stepIndex = track.steps.findIndex((s, i) => i > 0 && at(s) > alongM);
  if (stepIndex < 0) stepIndex = track.steps.length - 1;
  const step = track.steps[stepIndex] ?? null;
  return {
    track,
    alongM,
    offM,
    offCount: !good ? (last?.offCount ?? 0) : off ? (last?.offCount ?? 0) + 1 : 0,
    joined,
    remainingM: track.totalM - alongM,
    step,
    stepIndex,
    toStepM: step ? Math.max(0, at(step) - alongM) : 0,
  };
}

/** Metres to the pin when the rider is at the stop, or null. A straight line: the road can end before the pin. */
export function atStop(rider: Fix | null, pin: LatLng | null): number | null {
  if (!rider || !pin || (rider.accuracy ?? 0) > AT_STOP_M) return null;
  const m = haversineKm(rider, pin) * 1000;
  return m <= AT_STOP_M ? m : null;
}

export interface Eta {
  km: number;
  min: number;
  /** True when this is a straight-line guess and not a road distance. */
  estimate: boolean;
}

/** Distance and time left from where the rider is now. `from` is where the plan started. */
export function routeEta(
  plan: RoutePlan | null,
  from: LatLng | null,
  progress: Progress | null,
  rider: LatLng | null,
  to: LatLng | null
): Eta | null {
  if (progress) {
    const { remainingM, track } = progress;
    const min = track.totalM ? (track.durationMin * remainingM) / track.totalM : 0;
    return { km: remainingM / 1000, min: Math.max(1, Math.round(min)), estimate: false };
  }
  const guess = plan?.routes[0];
  if (guess && !rider) return { km: guess.distanceKm, min: Math.max(1, Math.round(guess.durationMin)), estimate: plan.source !== 'road' };
  const goal = plan?.destination ?? to;
  if (!rider || !goal) return null;
  const km = haversineKm(rider, goal);
  const startKm = from ? haversineKm(from, goal) : 0;
  if (!guess || startKm < 0.05) return { km, min: estimateEtaMinutes(km), estimate: true };
  const left = km / startKm;
  return { km: guess.distanceKm * left, min: Math.max(1, Math.round(guess.durationMin * left)), estimate: true };
}

// ─── Words ───────────────────────────────────────────────────────────────────

export type GuideLang = 'en' | 'hi';
export type Stage = 'start' | 'far' | 'near';
export interface Said {
  step: number;
  stage: Stage;
}

/**
 * Whether to speak now: once at the start, once at about 200 m and once at about
 * 40 m (45, because the rider moves on between two fixes). `said` is the last thing spoken on this route.
 */
export function whatToSay(said: Said | null, p: Progress): Said | null {
  if (!p.step || p.offM > OFF_ROUTE_M || p.offCount >= OFF_ROUTE_FIXES) return null;
  const same = said?.step === p.stepIndex ? said.stage : null;
  if (p.toStepM <= NEAR_M) return same === 'near' ? null : { step: p.stepIndex, stage: 'near' };
  if (p.toStepM <= FAR_M) return same === 'far' || same === 'near' ? null : { step: p.stepIndex, stage: 'far' };
  if (said) return null;
  return { step: p.stepIndex, stage: p.toStepM > FAR_M + 100 ? 'start' : 'far' };
}

const roundM = (m: number) => (m < 100 ? Math.max(10, Math.round(m / 10) * 10) : Math.round(m / 50) * 50);

/** "40 m", "250 m", "1.4 km" */
export function distanceText(m: number): string {
  return roundM(m) < 1000 ? `${roundM(m)} m` : `${(m / 1000).toFixed(1)} km`;
}

/** Road name from the server's English text, if it has one. */
export function roadOf(step: RouteStep): string | null {
  return /\b(?:onto|on) (?!the (?:left|right)\b)(.+?)(?:\. .*|\.)?$/i.exec(step.text)?.[1] ?? null;
}

const HINDI: Record<RouteStep['kind'], string> = {
  depart: 'सीधे चलें',
  straight: 'सीधे चलें',
  left: 'बाएँ मुड़ें',
  right: 'दाएँ मुड़ें',
  'slight-left': 'थोड़ा बाएँ मुड़ें',
  'slight-right': 'थोड़ा दाएँ मुड़ें',
  'sharp-left': 'तीखा बाएँ मुड़ें',
  'sharp-right': 'तीखा दाएँ मुड़ें',
  uturn: 'यू-टर्न लें',
  roundabout: 'गोल चक्कर में जाएँ',
  arrive: 'आप पहुँच गए हैं',
};

/** The step as shown on the card. */
export function stepText(step: RouteStep, lang: GuideLang): string {
  if (lang === 'en') return step.text;
  // Ferries and the like come as "straight": only the English text says what to do.
  if (step.kind === 'straight' && !/^(?:continue|keep|drive)\b/i.test(step.text)) return step.text;
  const exit = step.kind === 'roundabout' ? /(\d+)(?:st|nd|rd|th) exit/i.exec(step.text)?.[1] : null;
  const action = exit ? `गोल चक्कर पर ${exit} नंबर के रास्ते से निकलें` : /^exit the roundabout/i.test(step.text) ? 'गोल चक्कर से निकलें' : HINDI[step.kind];
  const road = step.kind === 'arrive' ? null : roadOf(step);
  return road ? `${action}, ${road}` : action;
}

/** The step as spoken. */
export function spokenText(step: RouteStep, toM: number, stage: Stage, lang: GuideLang): string {
  const text = stepText(step, lang);
  if (stage === 'near') return text;
  const km = roundM(toM) >= 1000;
  const n = km ? (toM / 1000).toFixed(1) : String(roundM(toM));
  if (lang === 'hi') {
    const far = `${n} ${km ? 'किलोमीटर' : 'मीटर'}`;
    return step.kind === 'arrive' ? `आपकी मंज़िल ${far} दूर है` : `${far} बाद ${text}`;
  }
  const far = `${n} ${km ? 'kilometres' : 'metres'}`;
  return step.kind === 'arrive' ? `Your stop is in ${far}` : `In ${far}, ${text.charAt(0).toLowerCase()}${text.slice(1)}`;
}
