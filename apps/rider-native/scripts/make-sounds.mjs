/**
 * Makes the sounds of modules/order-alarm from sine waves: nothing is downloaded, nothing needs a licence.
 * A notification channel cannot play quieter than its file, so every sound is stored in five loudness steps:
 * order_<name>.mp3 is step 5, order_<name>_1.mp3 to _4.mp3 are quieter by 5 dB each.
 * alarm, bell and siren are older recordings of ours: only their quieter steps are made here.
 *
 * Needs ffmpeg. Run: node scripts/make-sounds.mjs
 */
import { Buffer } from 'node:buffer';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const RAW = fileURLToPath(new URL('../modules/order-alarm/android/src/main/res/raw/', import.meta.url));
const RATE = 44100;

/** One note: start and length in seconds, pitch in Hz (or from, to), the share of each overtone, and how fast it fades. */
const note = (at, length, pitch, overtones, fade = 0) => ({ at, length, pitch: [pitch].flat(), overtones, fade });
const BELL = [1, 0.5, 0.3, 0.15];
const REED = [1, 0.7, 0.55, 0.4, 0.3];
const PURE = [1, 0.15];
const NEW = {
  chime: [note(0, 0.5, 784, BELL, 5), note(0.22, 0.5, 988, BELL, 5), note(0.44, 1.0, 1319, BELL, 4)],
  falling: [0, 1.1].flatMap((t) => [note(t, 0.28, 740, REED), note(t + 0.3, 0.28, 554, REED), note(t + 0.6, 0.42, 370, REED)]),
  ping: [note(0, 0.9, 1760, BELL, 6)],
  beeps: [0, 0.16, 0.32, 0.8, 0.96, 1.12].map((t) => note(t, 0.1, 2100, PURE)),
  horn: [note(0, 0.45, 311, REED), note(0, 0.45, 392, REED), note(0.6, 0.9, 311, REED), note(0.6, 0.9, 392, REED)],
};

function wav(notes) {
  const out = new Float64Array(Math.ceil((Math.max(...notes.map((n) => n.at + n.length)) + 0.05) * RATE));
  for (const n of notes) {
    const count = Math.round(n.length * RATE);
    let phase = 0;
    for (let i = 0; i < count; i++) {
      const [from, to = from] = n.pitch;
      phase += (2 * Math.PI * (from + ((to - from) * i) / count)) / RATE;
      const edge = Math.min(1, i / (0.008 * RATE), (count - i) / (0.03 * RATE)); // no clicks
      const shape = edge * Math.exp(-n.fade * (i / RATE));
      n.overtones.forEach((share, k) => (out[Math.round(n.at * RATE) + i] += share * shape * Math.sin(phase * (k + 1))));
    }
  }
  const peak = out.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
  const pcm = Int16Array.from(out, (v) => Math.round((v / peak) * 0.95 * 32767));
  const head = Buffer.alloc(44);
  head.write('RIFF', 0); head.writeUInt32LE(36 + pcm.byteLength, 4); head.write('WAVEfmt ', 8);
  head.writeUInt32LE(16, 16); head.writeUInt16LE(1, 20); head.writeUInt16LE(1, 22); head.writeUInt32LE(RATE, 24);
  head.writeUInt32LE(RATE * 2, 28); head.writeUInt16LE(2, 32); head.writeUInt16LE(16, 34);
  head.write('data', 36); head.writeUInt32LE(pcm.byteLength, 40);
  return Buffer.concat([head, Buffer.from(pcm.buffer)]);
}

const ffmpeg = (from, db, to) =>
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', from, '-af', `volume=${db}dB`, '-ac', '1', '-b:a', '64k', '-map_metadata', '-1', join(RAW, to)]);
const tmp = mkdtempSync(join(tmpdir(), 'sounds-'));
for (const name of ['alarm', 'bell', 'siren', ...Object.keys(NEW)]) {
  let from = join(RAW, `order_${name}.mp3`);
  if (NEW[name]) {
    from = join(tmp, `${name}.wav`);
    writeFileSync(from, wav(NEW[name]));
    ffmpeg(from, 0, `order_${name}.mp3`);
  }
  for (const step of [1, 2, 3, 4]) ffmpeg(from, -5 * (5 - step), `order_${name}_${step}.mp3`);
}
rmSync(tmp, { recursive: true });
