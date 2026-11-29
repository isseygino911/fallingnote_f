// Contract from docs/plans/transpose-sheet.md ("src/key.ts"): `./key.ts` exports Key, Mode, Direction, KEYS,
// keyName, transposeInterval, semitonesBetween and keyAtSemitones. Only the fifths matter for the interval,
// with d = to.fifths - from.fifths. Details pinned here where the plan leaves them open:
// - The `up` table is checked for every d from -14 to 14; the keys are built inside -7..7 (from -7 or 7).
// - An interval's size is its real size: 7d mod 12 semitones, except that A7 (d = 12) is 12, not 0.
//   So d = 12: up A7 (+12), down -d2 (0), nearest -d2 (0); d = -12: up d2 (0), down -A7 (-12), nearest d2 (0).
//   Down is the negative of the size of the `up` interval of -d.
// - keyAtSemitones: of the spellings with fifths in -7..7 the fewest accidentals wins, and a tie
//   (6 sharps / 6 flats) goes to the sharps whatever `from` is; n = 0 returns `from` as given.
import { describe, expect, it } from 'vitest';
import type { Direction, Key, Mode } from './key.ts';
import { KEYS, keyAtSemitones, keyName, semitonesBetween, signatureOf, transposeInterval } from './key.ts';

const mod = (n: number, m: number) => ((n % m) + m) % m;
const major = (fifths: number): Key => ({ fifths, mode: 'major' });
const minor = (fifths: number): Key => ({ fifths, mode: 'minor' });
const FIFTHS = Array.from({ length: 15 }, (_, i) => i - 7);
const DIRECTIONS: Direction[] = ['nearest', 'up', 'down'];

/** The plan's rising interval for d fifths, d from -14 to 14. */
const UP: Record<number, string> = {
  [-14]: 'dd8',
  [-13]: 'dd5',
  [-12]: 'd2',
  [-11]: 'd6',
  [-10]: 'd3',
  [-9]: 'd7',
  [-8]: 'd4',
  [-7]: 'd8',
  [-6]: 'd5',
  [-5]: 'm2',
  [-4]: 'm6',
  [-3]: 'm3',
  [-2]: 'm7',
  [-1]: 'P4',
  0: 'P1',
  1: 'P5',
  2: 'M2',
  3: 'M6',
  4: 'M3',
  5: 'M7',
  6: 'A4',
  7: 'A1',
  8: 'A5',
  9: 'A2',
  10: 'A6',
  11: 'A3',
  12: 'A7',
  13: 'AA4',
  14: 'AA1',
};
const DISTANCES = Object.keys(UP).map(Number);
const MOVING = DISTANCES.filter((d) => d !== 0);

/** Two keys d fifths apart, inside -7..7. */
function keysApart(d: number, mode: Mode = 'major'): { from: Key; to: Key } {
  const start = d >= 0 ? -7 : 7;
  return { from: { fifths: start, mode }, to: { fifths: start + d, mode } };
}

/** Size of the rising interval: 7d mod 12, except the one 7th that would be 0 (A7). */
const upSemitones = (d: number) => (d === 12 ? 12 : mod(7 * d, 12));
const downSemitones = (d: number) => 0 - upSemitones(-d);

/** Independent oracle: the spellings n semitones from `from`, fewest accidentals first, sharps before flats. */
function expectedFifths(from: Key, n: number): number {
  return FIFTHS.filter((f) => mod(7 * (f - from.fifths), 12) === mod(n, 12)).sort(
    (a, b) => Math.abs(a) - Math.abs(b) || b - a,
  )[0];
}

describe('KEYS', () => {
  it('holds all 30 keys: fifths -7..7 major, then -7..7 minor', () => {
    expect(KEYS).toHaveLength(30);
    expect(KEYS).toEqual([...FIFTHS.map(major), ...FIFTHS.map(minor)]);
  });
});

describe('signatureOf', () => {
  const names = (mode: 'major' | 'minor') =>
    Array.from({ length: 12 }, (_, tonic) => keyName(signatureOf({ tonic, mode })));

  it('names every song key as the player spells it, with ♯ and ♭', () => {
    const tonics = ['C', 'C♯', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'A♭', 'A', 'B♭', 'B'];
    expect(names('major')).toEqual(tonics.map((tonic) => `${tonic} major`));
    expect(names('minor')).toEqual(tonics.map((tonic) => `${tonic} minor`));
  });

  it('gives the key signature', () => {
    expect(signatureOf({ tonic: 8, mode: 'major' })).toEqual({ fifths: -4, mode: 'major' });
    expect(signatureOf({ tonic: 9, mode: 'minor' })).toEqual({ fifths: 0, mode: 'minor' });
  });
});

describe('keyName', () => {
  it('names the examples of the plan', () => {
    expect(keyName(major(6))).toBe('F♯ major');
    expect(keyName(minor(-6))).toBe('E♭ minor');
    expect(keyName(major(0))).toBe('C major');
    expect(keyName(minor(0))).toBe('A minor');
  });

  it('names every major key', () => {
    const names = ['C♭', 'G♭', 'D♭', 'A♭', 'E♭', 'B♭', 'F', 'C', 'G', 'D', 'A', 'E', 'B', 'F♯', 'C♯'];
    expect(FIFTHS.map((f) => keyName(major(f)))).toEqual(names.map((name) => `${name} major`));
  });

  it('names every minor key', () => {
    const names = ['A♭', 'E♭', 'B♭', 'F', 'C', 'G', 'D', 'A', 'E', 'B', 'F♯', 'C♯', 'G♯', 'D♯', 'A♯'];
    expect(FIFTHS.map((f) => keyName(minor(f)))).toEqual(names.map((name) => `${name} minor`));
  });
});

describe('transposeInterval', () => {
  it('is P1 for no change, in every direction', () => {
    for (const direction of DIRECTIONS) {
      expect(transposeInterval(major(3), major(3), direction)).toBe('P1');
      expect(transposeInterval(minor(-4), minor(-4), direction)).toBe('P1');
    }
  });

  it.each(DISTANCES)('up for %i fifths is the plan\'s rising interval', (d) => {
    const { from, to } = keysApart(d);
    expect(transposeInterval(from, to, 'up')).toBe(UP[d]);
  });

  it.each(MOVING)('down for %i fifths is "-" and the up interval of the opposite distance', (d) => {
    const { from, to } = keysApart(d);
    expect(transposeInterval(from, to, 'down')).toBe(`-${UP[-d]}`);
  });

  it('gives the down examples of the plan', () => {
    expect(transposeInterval(major(0), major(1), 'down')).toBe('-P4');
    expect(transposeInterval(major(0), major(7), 'down')).toBe('-d8');
  });

  it.each(MOVING)('nearest for %i fifths is up when it is 6 semitones or fewer, otherwise down', (d) => {
    const { from, to } = keysApart(d);
    const expected = upSemitones(d) <= 6 ? UP[d] : `-${UP[-d]}`;
    expect(transposeInterval(from, to, 'nearest')).toBe(expected);
  });

  it('gives the examples of the plan', () => {
    expect(transposeInterval(major(6), major(7), 'nearest')).toBe('-P4');
    expect(transposeInterval(major(6), major(7), 'up')).toBe('P5');
    expect(transposeInterval(major(0), major(7), 'nearest')).toBe('A1');
    expect(transposeInterval(major(-4), major(-3), 'nearest')).toBe('-P4');
    expect(transposeInterval(major(-4), major(-3), 'up')).toBe('P5');
    expect(transposeInterval(major(0), major(-5), 'nearest')).toBe('m2');
  });

  it('picks -d2 for d = 12 and d2 for d = -12 as the nearest', () => {
    const [from12, to12] = Object.values(keysApart(12)) as [Key, Key];
    const [from_12, to_12] = Object.values(keysApart(-12)) as [Key, Key];
    expect(transposeInterval(from12, to12, 'nearest')).toBe('-d2');
    expect(transposeInterval(from_12, to_12, 'nearest')).toBe('d2');
  });

  it('looks only at the fifths, not the mode', () => {
    for (const direction of DIRECTIONS) {
      expect(transposeInterval(minor(2), minor(-1), direction)).toBe(transposeInterval(major(2), major(-1), direction));
      expect(transposeInterval(minor(2), major(-1), direction)).toBe(transposeInterval(major(2), major(-1), direction));
    }
  });
});

describe('semitonesBetween', () => {
  it('is 0 for no change, in every direction', () => {
    for (const direction of DIRECTIONS) expect(semitonesBetween(major(-2), major(-2), direction)).toBe(0);
  });

  it.each(MOVING)('up for %i fifths is the size of the rising interval', (d) => {
    const { from, to } = keysApart(d);
    expect(semitonesBetween(from, to, 'up')).toBe(upSemitones(d));
  });

  it.each(MOVING)('down for %i fifths is minus the size of the opposite rising interval', (d) => {
    const { from, to } = keysApart(d);
    expect(semitonesBetween(from, to, 'down')).toBe(downSemitones(d));
  });

  it.each(MOVING)('nearest for %i fifths lies in -5..6', (d) => {
    const { from, to } = keysApart(d);
    const semitones = semitonesBetween(from, to, 'nearest');
    expect(semitones).toBe(upSemitones(d) <= 6 ? upSemitones(d) : downSemitones(d));
    expect(semitones).toBeGreaterThanOrEqual(-5);
    expect(semitones).toBeLessThanOrEqual(6);
  });

  it('gives the examples of the plan', () => {
    expect(semitonesBetween(major(0), major(1), 'down')).toBe(-5);
    expect(semitonesBetween(major(0), major(1), 'up')).toBe(7);
    expect(semitonesBetween(major(6), major(7), 'nearest')).toBe(-5);
    expect(semitonesBetween(major(6), major(7), 'up')).toBe(7);
    expect(semitonesBetween(major(0), major(7), 'nearest')).toBe(1);
    expect(semitonesBetween(major(-4), major(-3), 'nearest')).toBe(-5);
    expect(semitonesBetween(major(0), major(-5), 'nearest')).toBe(1);
  });

  it('sizes A7 as 12 and d2 as 0 (d = 12 and d = -12)', () => {
    const [up12, up12to] = Object.values(keysApart(12)) as [Key, Key];
    expect(semitonesBetween(up12, up12to, 'up')).toBe(12);
    expect(semitonesBetween(up12, up12to, 'down')).toBe(0);
    expect(semitonesBetween(up12, up12to, 'nearest')).toBe(0);
    const [down12, down12to] = Object.values(keysApart(-12)) as [Key, Key];
    expect(semitonesBetween(down12, down12to, 'up')).toBe(0);
    expect(semitonesBetween(down12, down12to, 'down')).toBe(-12);
    expect(semitonesBetween(down12, down12to, 'nearest')).toBe(0);
  });
});

describe('keyAtSemitones', () => {
  it('returns from itself for 0, whatever its fifths', () => {
    for (const fifths of FIFTHS) {
      expect(keyAtSemitones(major(fifths), 0)).toEqual(major(fifths));
      expect(keyAtSemitones(minor(fifths), 0)).toEqual(minor(fifths));
    }
  });

  it('steps from C major to the key with the fewest accidentals', () => {
    const fifthsFromC = [1, -4, 3, -2, 5, 0, -5, 2, -3, 4, -1, 6];
    expect([-5, -4, -3, -2, -1, 0, 1, 2, 3, 4, 5, 6].map((n) => keyAtSemitones(major(0), n))).toEqual(fifthsFromC.map(major));
  });

  it('prefers the flat key a semitone up from C major: D♭, not C♯', () => {
    expect(keyAtSemitones(major(0), 1)).toEqual(major(-5));
  });

  it('prefers 6 sharps to 6 flats', () => {
    expect(keyAtSemitones(major(0), 6)).toEqual(major(6));
    expect(keyAtSemitones(minor(0), 6)).toEqual(minor(6));
  });

  it('prefers 6 sharps to 6 flats from any key: C♭ major down 5 is F♯, not G♭', () => {
    expect(keyAtSemitones(major(-7), -5)).toEqual(major(6));
    expect(keyAtSemitones(minor(-7), -5)).toEqual(minor(6));
  });

  it('keeps the mode of from', () => {
    expect(keyAtSemitones(minor(0), 1)).toEqual(minor(-5));
    expect(keyAtSemitones(minor(0), -3)).toEqual(minor(3));
  });

  it('counts from the key it is given, not from C', () => {
    expect(keyAtSemitones(major(6), 1)).toEqual(major(1));
    expect(keyAtSemitones(major(-4), -5)).toEqual(major(-3));
    expect(keyAtSemitones(major(-6), 6)).toEqual(major(0));
  });

  it('gives the fewest-accidentals spelling, sharps on a tie, for every key and step', () => {
    for (const from of KEYS) {
      for (let n = -5; n <= 6; n += 1) {
        if (n === 0) continue;
        expect(keyAtSemitones(from, n), `${keyName(from)} ${n}`).toEqual({ fifths: expectedFifths(from, n), mode: from.mode });
      }
    }
  });

  it('lands n semitones away for every key and step, inside -7..7', () => {
    for (const from of KEYS) {
      for (let n = -5; n <= 6; n += 1) {
        const to = keyAtSemitones(from, n);
        expect(to.fifths).toBeGreaterThanOrEqual(-7);
        expect(to.fifths).toBeLessThanOrEqual(7);
        expect(semitonesBetween(from, to, 'nearest')).toBe(n);
      }
    }
  });
});

describe('octaves', () => {
  const c: Key = { fifths: 0, mode: 'major' };
  const g: Key = { fifths: 1, mode: 'major' };

  it('moves a sheet that keeps its key by whole octaves', () => {
    expect(transposeInterval(c, c, 'nearest', 1)).toBe('P8');
    expect(transposeInterval(c, c, 'nearest', -1)).toBe('-P8');
    expect(transposeInterval(c, c, 'nearest', 2)).toBe('P15');
    expect(semitonesBetween(c, c, 'nearest', -2)).toBe(-24);
  });

  it('widens an interval that already goes the same way', () => {
    expect(transposeInterval(c, g, 'up', 1)).toBe('P12');
    expect(transposeInterval(c, g, 'down', -1)).toBe('-P11');
    expect(semitonesBetween(c, g, 'down', -1)).toBe(-17);
  });

  it('turns an interval round when the octave goes the other way', () => {
    // down a 4th, an octave higher, is up a 5th
    expect(transposeInterval(c, g, 'nearest', 1)).toBe('P5');
    expect(transposeInterval(c, g, 'up', -1)).toBe('-P4');
    expect(transposeInterval(c, g, 'up', -2)).toBe('-P11');
  });

  it('adds exactly 12 semitones per octave for every pair of keys and direction', () => {
    for (const from of KEYS) {
      for (const to of KEYS.filter((key) => key.mode === from.mode)) {
        for (const direction of ['nearest', 'up', 'down'] as const) {
          for (const octaves of [-2, -1, 1, 2]) {
            expect(semitonesBetween(from, to, direction, octaves), `${keyName(from)} → ${keyName(to)} ${direction} ${octaves}`).toBe(
              semitonesBetween(from, to, direction) + 12 * octaves,
            );
          }
        }
      }
    }
  });
});
