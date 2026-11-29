import type { Key as SongKey } from '../shared/types.ts';

export type Mode = 'major' | 'minor';
/** fifths: sharps (positive) or flats (negative) in the signature, -7..7 */
export interface Key {
  fifths: number;
  mode: Mode;
}
export type Direction = 'nearest' | 'up' | 'down';

const MAX_FIFTHS = 7;
const FIFTHS = Array.from({ length: 2 * MAX_FIFTHS + 1 }, (_, i) => i - MAX_FIFTHS);

/** Every key: fifths -7..7 major, then -7..7 minor. */
export const KEYS: Key[] = (['major', 'minor'] as const).flatMap((mode) => FIFTHS.map((fifths) => ({ fifths, mode })));

/** The major tonic for fifths -7..10; a minor key's tonic is the major one 3 fifths up. */
const TONICS = ['C♭', 'G♭', 'D♭', 'A♭', 'E♭', 'B♭', 'F', 'C', 'G', 'D', 'A', 'E', 'B', 'F♯', 'C♯', 'G♯', 'D♯', 'A♯'];
const MINOR_OFFSET = 3;

export function keyName({ fifths, mode }: Key): string {
  const shifted = mode === 'minor' ? fifths + MINOR_OFFSET : fifths;
  return `${TONICS[shifted + MAX_FIFTHS]} ${mode}`;
}

const mod = (n: number, m: number) => ((n % m) + m) % m;

/** Fewest fifths a song's major key is given: A♭ with 4 flats. The most is 7 sharps, so the black keys are C♯, E♭, F♯, A♭ and B♭, as the player spells them. */
const MIN_SONG_FIFTHS = -4;

/** A song's key as a key signature, so that it is named the way a sheet's key is. */
export function signatureOf({ tonic, mode }: SongKey): Key {
  const major = mod(7 * tonic - MIN_SONG_FIFTHS, 12) + MIN_SONG_FIFTHS;
  return { fifths: mode === 'minor' ? major - MINOR_OFFSET : major, mode };
}

/** Semitones of the perfect or major interval over each staff step, 0 for a unison to 11 for a seventh. */
const BASE_SEMITONES = [0, 2, 4, 5, 7, 9, 11];
const PERFECT_STEPS = new Set([0, 3, 4]);

const OCTAVE_STEPS = 7;
const OCTAVE_SEMITONES = 12;

interface Rising {
  quality: string;
  /** the interval's number: 1 for a unison to 8 for an octave */
  number: number;
  semitones: number;
}

/** The rising interval of less than an octave that is `d` fifths away, as the size Verovio names it by. */
function rising(d: number): Rising {
  if (d === 0) return { quality: 'P', number: 1, semitones: 0 };
  const steps = mod(4 * d, OCTAVE_STEPS);
  // how far the size is from the perfect or major one, folded to -6..5 so a wrapped size is read right
  const offset = mod(mod(7 * d, OCTAVE_SEMITONES) - BASE_SEMITONES[steps] + 6, OCTAVE_SEMITONES) - 6;
  const perfect = PERFECT_STEPS.has(steps);
  const quality =
    offset > 0
      ? 'A'.repeat(offset)
      : offset === 0
        ? perfect ? 'P' : 'M'
        : !perfect && offset === -1
          ? 'm'
          : 'd'.repeat(-offset - (perfect ? 0 : 1));
  // a diminished unison is really a diminished octave
  const octave = steps === 0 && offset < 0;
  // not just 7d mod 12: an augmented seventh is a full octave
  return {
    quality,
    number: steps + 1 + (octave ? OCTAVE_STEPS : 0),
    semitones: BASE_SEMITONES[steps] + offset + (octave ? OCTAVE_SEMITONES : 0),
  };
}

/**
 * The interval that takes `from` to `to` in the direction, moved by whole octaves (negative: lower):
 * its name and its signed size in semitones.
 */
function interval(from: Key, to: Key, direction: Direction, octaves: number): { name: string; semitones: number } {
  const d = to.fifths - from.fifths;
  let goesUp = d === 0 ? octaves >= 0 : direction === 'up' || (direction === 'nearest' && rising(d).semitones <= 6);
  let extra = Math.abs(octaves);
  // the first octave against the interval's own direction turns it into its partner the other way
  if (d !== 0 && octaves !== 0 && octaves > 0 !== goesUp) {
    goesUp = !goesUp;
    extra -= 1;
  }
  const { quality, number, semitones } = rising(goesUp ? d : -d);
  const size = semitones + OCTAVE_SEMITONES * extra;
  // 0 - n, not -n, so a size of 0 is never -0
  return { name: `${goesUp ? '' : '-'}${quality}${number + OCTAVE_STEPS * extra}`, semitones: goesUp ? size : 0 - size };
}

export const transposeInterval = (from: Key, to: Key, direction: Direction, octaves = 0): string =>
  interval(from, to, direction, octaves).name;

export const semitonesBetween = (from: Key, to: Key, direction: Direction, octaves = 0): number =>
  interval(from, to, direction, octaves).semitones;

/**
 * The key `semitones` away from `from`, in the same mode. Of the spellings inside -7..7 the one
 * with fewest accidentals wins, and 6 sharps beats 6 flats.
 */
export function keyAtSemitones(from: Key, semitones: number): Key {
  if (semitones === 0) return from;
  // 7 fifths make one semitone, and 7 × 7 = 49 is 1 modulo 12
  const fifths = FIFTHS.filter((f) => mod(f - from.fifths - 7 * semitones, 12) === 0).reduce((best, f) =>
    Math.abs(f) < Math.abs(best) || (Math.abs(f) === Math.abs(best) && f > best) ? f : best,
  );
  return { fifths, mode: from.mode };
}
