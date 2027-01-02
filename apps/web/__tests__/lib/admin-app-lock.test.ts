/** The decisions of the app lock of Flavrly Admin: easy PINs, the pattern, waiting after wrong tries, when it locks. */
import { describe, expect, it } from 'vitest';
import { easyPin, joinDot, MAX_TRIES, mustLock, nextTry, startLock, waitLeft, type Tries } from '../../../admin-native/lib/lock-rules';

describe('easyPin', () => {
  it.each(['000000', '111111', '123456', '234567', '654321', '987654', '567890', '098765', '123123', '121212', '112112', '112233', '665544', '246802', '100000', '110011'])('%s is refused', (p) => expect(easyPin(p)).toBe(true));
  it.each(['194027', '830519', '271828', '402918', '120394'])('%s is fine', (p) => expect(easyPin(p)).toBe(false));
});

describe('joinDot', () => {
  const draw = (...dots: number[]) => dots.reduce<number[]>((p, d) => joinDot(p, d), []);
  it('takes a jumped dot along in every direction, once', () => {
    expect(draw(0, 2)).toEqual([0, 1, 2]);
    expect(draw(6, 0)).toEqual([6, 3, 0]);
    expect(draw(0, 8)).toEqual([0, 4, 8]);
    expect(draw(2, 6)).toEqual([2, 4, 6]);
    expect(draw(1, 7)).toEqual([1, 4, 7]);
    expect(draw(1, 0, 2)).toEqual([1, 0, 2]);
  });
  it('a slanted line jumps nothing, and a dot counts once', () => {
    for (const [a, b] of [[0, 4], [1, 3], [1, 5], [2, 4], [3, 7], [5, 7], [0, 5], [1, 6], [2, 8 - 1]]) expect(draw(a, b)).toEqual([a, b]);
    expect(draw(0, 1, 0)).toEqual([0, 1]);
  });
});

describe('wrong tries', () => {
  const after = (n: number, elapsed = 1000, boot = 5) => { let t: Tries | null = null; for (let i = 0; i < n; i++) t = nextTry(t, { elapsed, boot }); return t; };
  it('two are free, then the wait grows with each one up to the last', () => {
    expect([1, 2].map((n) => waitLeft(after(n), { elapsed: 1000, boot: 5 }))).toEqual([0, 0]);
    const waits = [3, 4, 5, 6, 7].map((n) => waitLeft(after(n), { elapsed: 1000, boot: 5 }));
    expect(waits[0]).toBe(30_000);
    expect(waits).toEqual([...waits].sort((a, b) => a - b));
    expect(new Set(waits).size).toBe(5);
    expect(after(MAX_TRIES)!.n).toBe(8);
  });
  it('runs out with the time of the phone, and a restart never shortens it', () => {
    const t = after(4, 500_000);
    expect(waitLeft(t, { elapsed: 530_000, boot: 5 })).toBe(30_000);
    expect(waitLeft(t, { elapsed: 560_000, boot: 5 })).toBe(0);
    expect(waitLeft(t, { elapsed: 10_000, boot: 6 })).toBe(50_000);
    expect(waitLeft(t, { elapsed: 600_000, boot: 6 })).toBe(0);
    expect(waitLeft(t, { elapsed: 10_000, boot: 5 })).toBe(50_000); // a phone that does not count its starts
  });
});

it('locks after the chosen time away, at once with 0, and never without having left', () => {
  const at = (elapsed: number, boot = 1) => ({ elapsed, boot });
  expect(mustLock(null, at(9e9), 0)).toBe(false);
  expect(mustLock(at(1000), at(1000), 0)).toBe(true);
  expect(mustLock(at(1000), at(60_999), 1)).toBe(false);
  expect(mustLock(at(1000), at(61_000), 1)).toBe(true);
  expect(mustLock(at(1000), at(61_000), 5)).toBe(false);
  expect(mustLock(at(0), at(900_000), 15)).toBe(true);
});

describe('the lock at the start', () => {
  const fails = () => { throw new Error('decrypt'); };
  it('none was ever chosen, or choosing was interrupted: not lost', () => expect(startLock(() => null, false)).toEqual({ lock: null, lost: false }));
  it('reads the chosen one, also an older one without a mark', () => {
    expect(startLock(() => 'pin', true)).toEqual({ lock: 'pin', lost: false });
    expect(startLock(() => 'pin', false)).toEqual({ lock: 'pin', lost: false });
  });
  it('is lost when the store fails, or has dropped what was chosen', () => {
    expect(startLock(fails, false)).toEqual({ lock: null, lost: true });
    expect(startLock(() => null, true)).toEqual({ lock: null, lost: true });
  });
  it('one failure is not proof', () => {
    let n = 0;
    expect(startLock(() => (n++ ? 'pin' : fails()), true)).toEqual({ lock: 'pin', lost: false });
  });
});
