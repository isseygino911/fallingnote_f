import { keyName, transposeKey } from '../shared/key.ts';
import type { Key } from '../shared/types.ts';

export const MIN_TRANSPOSE = -6;
export const MAX_TRANSPOSE = 6;

/** "+2" or "−6" for a non-zero transposition. */
function signedSemitones(semitones: number): string {
  return `${semitones > 0 ? '+' : '−'}${Math.abs(semitones)}`;
}

/** The key a song sounds in once transposed: "C major (−6)"; just its own key at 0. `name` spells the key. */
export function transposedKeyLabel(key: Key, semitones: number, name = keyName): string {
  if (semitones === 0) return name(key);
  return `${name(transposeKey(key, semitones))} (${signedSemitones(semitones)})`;
}

/** "F# major → C major (−6)"; just the key name when not transposed. */
export function transposeLabel(key: Key, semitones: number): string {
  if (semitones === 0) return keyName(key);
  return `${keyName(key)} → ${transposedKeyLabel(key, semitones)}`;
}

/** "Song (+2).mid"; the transposition is left out at the original pitch. */
export function midiFilename(title: string, semitones: number): string {
  const suffix = semitones === 0 ? '' : ` (${signedSemitones(semitones)})`;
  return `${title.replace(/[\\/:*?"<>|]/g, '_')}${suffix}.mid`;
}
