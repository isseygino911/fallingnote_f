import { describe, expect, it } from 'vitest';
import type { Key } from '../shared/types.ts';
import { inScale, isKey, KEYS, keyLabel, keyOf, keyValue } from './scale.ts';

const C_MAJOR: Key = { tonic: 0, mode: 'major' };
const A_MINOR: Key = { tonic: 9, mode: 'minor' };
const C_MAJOR_CLASSES = [0, 2, 4, 5, 7, 9, 11];

/** The pitch classes of MIDI 60–71 that `key` holds. */
const classesIn = (key: Key | null) => Array.from({ length: 12 }, (_, i) => 60 + i).filter((pitch) => inScale(pitch, key)).map((pitch) => pitch % 12);

describe('KEYS', () => {
  it('lists the twelve majors then the twelve minors', () => {
    expect(KEYS).toHaveLength(24);
    expect(KEYS.slice(0, 12)).toEqual(Array.from({ length: 12 }, (_, tonic) => ({ tonic, mode: 'major' })));
    expect(KEYS.slice(12)).toEqual(Array.from({ length: 12 }, (_, tonic) => ({ tonic, mode: 'minor' })));
  });

  it('has no duplicates', () => {
    expect(new Set(KEYS.map(keyValue)).size).toBe(24);
  });
});

describe('inScale', () => {
  it('holds every pitch when there is no key', () => {
    expect(classesIn(null)).toHaveLength(12);
    expect(inScale(0, null)).toBe(true);
    expect(inScale(127, null)).toBe(true);
  });

  it('holds exactly the major scale notes for C major', () => {
    expect(classesIn(C_MAJOR)).toEqual(C_MAJOR_CLASSES);
  });

  it.each([48, 72, 21, 108])('repeats every octave (pitch %i)', (pitch) => {
    expect(inScale(pitch, C_MAJOR)).toBe(C_MAJOR_CLASSES.includes(pitch % 12));
    expect(inScale(pitch + 1, C_MAJOR)).toBe(C_MAJOR_CLASSES.includes((pitch + 1) % 12));
  });

  it('gives A minor the same notes as C major', () => {
    expect(classesIn(A_MINOR)).toEqual(C_MAJOR_CLASSES);
  });

  it('uses the minor steps rather than the major ones', () => {
    expect(classesIn({ tonic: 0, mode: 'minor' })).toEqual([0, 2, 3, 5, 7, 8, 10]);
  });

  it('holds F# and not F in G major', () => {
    const gMajor: Key = { tonic: 7, mode: 'major' };
    expect(inScale(66, gMajor)).toBe(true);
    expect(inScale(65, gMajor)).toBe(false);
  });

  it('handles pitches below the tonic', () => {
    const bMajor: Key = { tonic: 11, mode: 'major' };
    expect(inScale(1, bMajor)).toBe(true);
    expect(inScale(0, bMajor)).toBe(false);
  });
});

describe('keyValue and keyOf', () => {
  it('writes no key as an empty string', () => {
    expect(keyValue(null)).toBe('');
  });

  it('writes a key as "tonic mode"', () => {
    expect(keyValue(C_MAJOR)).toBe('0 major');
    expect(keyValue(A_MINOR)).toBe('9 minor');
  });

  it.each(KEYS.map((key) => [keyValue(key), key] as const))('round-trips %s', (value, key) => {
    expect(keyOf(value)).toEqual(key);
    expect(keyOf(keyValue(key))).toEqual(key);
  });

  it.each(['', 'nonsense', '12 major', '0 dorian'])('reads %j as no key', (value) => {
    expect(keyOf(value)).toBeNull();
  });
});

describe('keyLabel', () => {
  it.each([
    [{ tonic: 0, mode: 'major' }, 'C major'],
    [{ tonic: 9, mode: 'minor' }, 'A minor'],
    [{ tonic: 6, mode: 'major' }, 'F# major'],
    [{ tonic: 3, mode: 'minor' }, 'Eb minor'],
  ] as [Key, string][])('names %j as %s', (key, label) => {
    expect(keyLabel(key)).toBe(label);
  });
});

describe('isKey', () => {
  it('accepts no key', () => {
    expect(isKey(null)).toBe(true);
  });

  it.each(KEYS.map((key) => [keyValue(key), key] as const))('accepts %s', (_value, key) => {
    expect(isKey(key)).toBe(true);
  });

  it.each([
    ['a tonic out of range', { tonic: 12, mode: 'major' }],
    ['an unknown mode', { tonic: 0, mode: 'dorian' }],
    ['a fractional tonic', { tonic: 1.5, mode: 'minor' }],
    ['a string', 'C major'],
    ['a number', 5],
    ['undefined', undefined],
    ['an empty object', {}],
  ])('rejects %s', (_name, value) => {
    expect(isKey(value)).toBe(false);
  });
});
