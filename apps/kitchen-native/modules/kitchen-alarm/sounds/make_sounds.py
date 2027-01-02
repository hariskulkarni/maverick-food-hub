#!/usr/bin/env python3
"""Makes the alarm sounds of the kitchen app and measures them. Only the Python standard library, no recordings.

    python3 make_sounds.py          writes ../android/src/main/res/raw/kitchen_*.wav and prints the table

Kitchen noise (fans, frying, water) is strongest below 1 kHz and hiss above 4 kHz, and the ear and small speakers are
best between, so each sound has most of its energy from 1 to 4 kHz. WAV, because Android starts it without a decoder
and every run of this script gives the same file.
"""
import cmath
import math
import pathlib
import struct
import sys
import wave

RATE = 22050
PEAK = 0.97  # -0.26 dBFS: near the top, and never clipped
OUT = pathlib.Path(__file__).resolve().parent.parent / 'android/src/main/res/raw'
TAU = 2 * math.pi


def silence(seconds):
    return [0.0] * round(seconds * RATE)


def add(out, at, samples):
    start = round(at * RATE)
    for i, v in enumerate(samples[:len(out) - start]):
        out[start + i] += v


def tone(seconds, freq, partials, decay=0.0, attack=0.004, release=0.008):
    """`freq`: Hz, or a function of time. `partials`: (multiple, level, extra decay). `decay`: 1/s."""
    out, phase, n = [], 0.0, round(seconds * RATE)
    for i in range(n):
        t = i / RATE
        f = freq(t) if callable(freq) else freq
        phase += f / RATE
        env = min(1.0, t / attack, (n - i) / RATE / release)
        out.append(env * sum(a * math.exp(-(decay + d) * t) * math.sin(TAU * m * phase) for m, a, d in partials if m * f < RATE * 0.45))
    return out


def buzz(base, top=4500, low=900):
    """All harmonics of `base`, strongest from 1 to 4 kHz."""
    return [(m, 1.0 if m * base >= low else 0.15, 0) for m in range(1, int(top / base) + 1)]


SQUARE = [(1, 1, 0), (3, 0.45, 0), (5, 0.2, 0)]
METAL = [(1, 1, 0), (1.51, 0.7, 1), (2.03, 0.8, 1.5), (2.74, 0.5, 3), (3.41, 0.3, 5)]


def drive(samples, amount):
    """Soft limiting: louder on average with the same peak."""
    top = max(map(abs, samples))
    return [math.tanh(amount * v / top) for v in samples]


def series(length, hits):
    out = silence(length)
    for at, samples in hits:
        add(out, at, samples)
    return out


def classic():  # the three rising notes of the website, with overtones that carry further
    parts = [(1, 0.8, 0), (2, 1, 0), (3, 0.6, 0)]
    notes = [(i * 0.2, tone(0.2, f, parts, 1)) for i, f in enumerate((800, 1046.5, 1318.5))]
    return drive(series(1.5, [(o + t, n) for o in (0, 0.8) for t, n in notes]), 2.5)


def bell():
    return drive(tone(2.2, 1180, METAL, 0.9), 6)


def double_bell():
    return drive(series(2.0, [(0, tone(0.5, 1480, METAL, 3)), (0.28, tone(1.7, 1480, METAL, 1.2))]), 6)


def school_bell():
    strike = tone(0.12, 1650, METAL, 14, attack=0.001)
    return drive(series(2.6, [(i / 18, strike) for i in range(45)]), 3)


def siren():
    return drive(tone(3.0, lambda t: 1650 - 800 * math.cos(TAU * t / 1.5), SQUARE), 2)


def alarm():
    rise = tone(0.42, lambda t: 1000 + 2200 * (t / 0.42) ** 1.5, SQUARE)
    return drive(series(2.5, [(i * 0.5, rise) for i in range(5)]), 2)


def beep():
    one = tone(0.085, 2050, SQUARE, attack=0.002, release=0.004)
    return drive(series(2.0, [(g * 1.0 + i * 0.15, one) for g in range(2) for i in range(4)]), 2)


def buzzer():  # a harsh rattle: 115 times a second on and off
    def rattle(s):
        return [v * (1 if i / RATE * 115 % 1 < 0.6 else 0.15) for i, v in enumerate(tone(s, 1265, [(1, 1, 0), (2, 0.8, 0), (3, 0.5, 0)]))]
    return drive(series(1.9, [(0, rattle(0.6)), (0.75, rattle(1.1))]), 3)


def horn():
    def blow(s):
        a, b = tone(s, 415, buzz(415), attack=0.03, release=0.05), tone(s, 523, buzz(523), attack=0.03, release=0.05)
        return [x + y for x, y in zip(a, b)]
    return drive(series(2.3, [(0, blow(0.45)), (0.6, blow(1.6))]), 3)


def chime():
    parts = [(1, 1, 0), (2, 0.5, 1.5), (3, 0.3, 3)]
    return drive(series(2.6, [(i * 0.3, tone(2.6 - i * 0.3, f, parts, 1.8)) for i, f in enumerate((2093, 1661, 1319, 1047))]), 2.5)


def marimba():
    parts = [(1, 1, 0), (2, 0.5, 2), (4, 0.4, 10)]
    notes = (1047, 1319, 1568, 1319, 1568, 2093)
    return drive(series(2.0, [(i * 0.16 + r * 1.0, tone(0.45, f, parts, 9, attack=0.002)) for r in range(2) for i, f in enumerate(notes)]), 3)


def phone():
    def ring(s):
        a = tone(s, 1400, SQUARE)
        b = tone(s, 1750, SQUARE)
        return [x if int(i / RATE * 40) % 2 else y for i, (x, y) in enumerate(zip(a, b))]
    return drive(series(2.4, [(0, ring(0.5)), (0.7, ring(0.5)), (1.6, ring(0.5))]), 2)


def whistle():
    def blow(s):
        return tone(s, lambda t: 2700 + 180 * math.sin(TAU * 32 * t), [(1, 1, 0), (1.03, 0.6, 0)], attack=0.02, release=0.03)
    return drive(series(1.9, [(0, blow(0.25)), (0.4, blow(0.25)), (0.8, blow(1.0))]), 2)


def arcade():
    notes = (1047, 1319, 1568, 2093, 2637, 2093, 2637, 3136)
    return drive(series(2.0, [(r * 1.0 + i * 0.09, tone(0.085, f, SQUARE, attack=0.002, release=0.004)) for r in range(2) for i, f in enumerate(notes)]), 2)


def gong():  # one long, low blow
    return drive(tone(3.0, 620, [(1, 0.5, 0), (2.0, 1, 0), (2.76, 0.8, 0.5), (3.9, 0.6, 1), (5.1, 0.4, 2)], 0.7, attack=0.01), 6)


def sonar():  # a high ping and its echo, far apart
    ping = tone(0.9, 2600, [(1, 1, 0), (0.5, 0.3, 0)], 2.5, attack=0.003)
    return drive(series(2.8, [(0, ping), (1.4, ping), (0.35, [0.5 * v for v in ping]), (1.75, [0.5 * v for v in ping])]), 4)


def cuckoo():
    parts = [(1, 1, 0), (2, 0.5, 0), (3, 0.25, 0)]
    return drive(series(2.4, [(o + t, tone(s, f, parts, 1, attack=0.02, release=0.04)) for o in (0, 1.2) for t, s, f in ((0, 0.25, 1568), (0.4, 0.5, 1245))]), 3)


def trumpet():
    def blow(s, f):
        return tone(s, lambda t: f * (1 + 0.006 * math.sin(TAU * 6 * t)), buzz(f), attack=0.02, release=0.03)
    return drive(series(2.0, [(0, blow(0.14, 523)), (0.18, blow(0.14, 523)), (0.36, blow(0.14, 523)), (0.54, blow(0.4, 698)), (1.0, blow(0.2, 523)), (1.24, blow(0.75, 698))]), 3)


def knock():  # wood, three at a time
    hit = tone(0.16, 1150, [(1, 1, 0), (1.9, 0.8, 8), (2.7, 0.5, 15)], 16, attack=0.001)
    return drive(series(2.0, [(r * 1.0 + i * 0.17, hit) for r in range(2) for i in range(3)]), 8)


def falling():
    fall = tone(0.7, lambda t: 3000 - 2000 * t / 0.7, SQUARE)
    return drive(series(2.4, [(i * 0.8, fall) for i in range(3)]), 2)


SOUNDS = [classic, bell, double_bell, school_bell, siren, alarm, beep, buzzer, horn, chime, marimba, phone, whistle, arcade, gong, sonar, cuckoo, trumpet, knock, falling]


def fft(x):
    n = len(x)
    if n == 1:
        return x
    even, odd = fft(x[::2]), fft(x[1::2])
    turned = [cmath.exp(-1j * TAU * k / n) * odd[k] for k in range(n // 2)]
    return [e + t for e, t in zip(even, turned)] + [e - t for e, t in zip(even, turned)]


def db(v):
    return 20 * math.log10(v) if v else -99.0


def measure(data):
    size = 1 << math.ceil(math.log2(len(data)))
    power = [abs(c) ** 2 for c in fft(data + [0.0] * (size - len(data)))[:size // 2]]
    band = sum(p for k, p in enumerate(power) if 1000 <= k * RATE / size <= 4000)
    rms = math.sqrt(sum(v * v for v in data) / len(data))
    share = band / sum(power)
    return db(max(map(abs, data))), db(rms), db(rms * math.sqrt(share)), share


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    total, bad = 0, False
    print(f'{"sound":12} {"s":>4} {"peak":>6} {"RMS":>6} {"1-4kHz":>7} {"share":>6}   (dBFS)')
    for make in SOUNDS:
        raw = make()
        top = max(map(abs, raw))
        pcm = [round(v / top * PEAK * 32767) for v in raw]
        path = OUT / f'kitchen_{make.__name__}.wav'
        with wave.open(str(path), 'wb') as f:
            f.setnchannels(1)
            f.setsampwidth(2)
            f.setframerate(RATE)
            f.writeframes(struct.pack(f'<{len(pcm)}h', *pcm))
        total += path.stat().st_size
        peak, rms, band, share = measure([v / 32768 for v in pcm])
        weak = peak > -0.1 or band < -14 or share < 0.6
        bad |= weak
        print(f'{make.__name__:12} {len(pcm) / RATE:4.1f} {peak:6.1f} {rms:6.1f} {band:7.1f} {share:6.0%}{"   TOO WEAK" if weak else ""}')
    print(f'{total / 1e6:.2f} MB')
    return bad or total > 3e6


if __name__ == '__main__':
    sys.exit(main())
