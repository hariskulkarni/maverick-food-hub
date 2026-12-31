/**
 * Order sounds, played through Web Audio so the volume works on every device
 * (iPhone and iPad ignore the volume of an <audio> element).
 */
import type { Tone } from './kitchen-settings';

type WindowWithWebkitAudio = Window & {
  webkitAudioContext?: typeof AudioContext;
};

let ctx: AudioContext | null = null;
let classic: Promise<AudioBuffer | null> | null = null;

/** The page's one audio context, or null where the browser has none. */
export function audioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  if (ctx && ctx.state !== 'closed') return ctx;
  const w = window as WindowWithWebkitAudio;
  const Ctor = window.AudioContext || w.webkitAudioContext;
  if (!Ctor) return null;
  // Without this an iPhone or iPad on silent plays nothing. An <audio> element was never affected.
  const session = (navigator as Navigator & { audioSession?: { type: string } }).audioSession;
  if (session) session.type = 'playback';
  ctx = new Ctor();
  return ctx;
}

function blip(c: AudioContext, out: AudioNode, freq: number, startOffset: number, duration: number, gainPeak = 0.35, type: OscillatorType = 'triangle') {
  const t0 = c.currentTime + startOffset;
  const osc = c.createOscillator();
  const gain = c.createGain();

  osc.type = type;
  osc.frequency.setValueAtTime(freq, t0);

  // Quick ADSR — sharp attack so it cuts through kitchen noise.
  gain.gain.setValueAtTime(0.0001, t0);
  gain.gain.exponentialRampToValueAtTime(gainPeak, t0 + 0.01);
  gain.gain.exponentialRampToValueAtTime(0.0001, t0 + duration);

  osc.connect(gain).connect(out);
  osc.start(t0);
  osc.stop(t0 + duration + 0.02);
}

type Player = (c: AudioContext, out: AudioNode) => void;
const SYNTH: Record<Exclude<Tone, 'classic'>, Player> = {
  // Two strikes, each a note with its overtone fading out.
  bell: (c, out) => [0, 0.45].forEach((t) => { blip(c, out, 988, t, 0.9, 0.5, 'sine'); blip(c, out, 2637, t, 0.5, 0.2, 'sine'); }),
  // Rising arpeggio: A5 -> C#6 -> E6.
  chime: (c, out) => { blip(c, out, 880, 0, 0.18); blip(c, out, 1108.7, 0.18, 0.18); blip(c, out, 1318.5, 0.36, 0.32, 0.4); },
  beep: (c, out) => [0, 0.22].forEach((t) => blip(c, out, 1000, t, 0.14, 0.3, 'square')),
  alarm: (c, out) => [0, 0.2, 0.4, 0.6].forEach((t, i) => blip(c, out, i % 2 ? 700 : 1400, t, 0.19, 0.4, 'square')),
};

function loadClassic(c: AudioContext): Promise<AudioBuffer | null> {
  classic ??= fetch('/sounds/kitchen.mp3')
    .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(String(r.status)))))
    .then((b) => c.decodeAudioData(b))
    .catch(() => { classic = null; return null; });
  return classic;
}

/**
 * Play one tone at `volume` percent. False when the browser still blocks sound:
 * notes queued then would all sound together at the first tap.
 */
export function playTone(tone: Tone, volume: number): boolean {
  const c = audioContext();
  if (!c || c.state !== 'running') return false;
  const out = c.createGain();
  out.gain.value = volume / 100;
  out.connect(c.destination);
  if (tone !== 'classic') {
    SYNTH[tone](c, out);
    return true;
  }
  void loadClassic(c).then((buffer) => {
    if (!buffer) return SYNTH.bell(c, out); // the file did not load: ring anyway
    const src = c.createBufferSource();
    src.buffer = buffer;
    src.connect(out);
    src.start();
  });
  return true;
}
