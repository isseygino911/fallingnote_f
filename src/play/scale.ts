import { pitchClassName } from '../shared/key.ts';
import type { Key } from '../shared/types.ts';

/** The notes of each scale, in semitones above its tonic. */
const STEPS: Record<Key['mode'], number[]> = {
  major: [0, 2, 4, 5, 7, 9, 11],
  minor: [0, 2, 3, 5, 7, 8, 10],
};

/** Every key a song can be in: the twelve majors, then the twelve minors. */
export const KEYS: Key[] = (['major', 'minor'] as const).flatMap((mode) => Array.from({ length: 12 }, (_, tonic) => ({ tonic, mode })));

/** Whether MIDI `pitch` is a note of `key`'s scale; every pitch is while the song has no key. */
export const inScale = (pitch: number, key: Key | null) => !key || STEPS[key.mode].includes((((pitch - key.tonic) % 12) + 12) % 12);

/** A key as a select's value and back: "0 major", "9 minor"; "" is no key. */
export const keyValue = (key: Key | null) => (key ? `${key.tonic} ${key.mode}` : '');
export const keyOf = (value: string): Key | null => KEYS.find((key) => keyValue(key) === value) ?? null;

/** "C major", "A minor". */
export const keyLabel = (key: Key) => `${pitchClassName(key.tonic)} ${key.mode}`;

export const isKey = (value: unknown): value is Key | null => value === null || KEYS.some((key) => keyValue(key) === keyValue(value as Key));
