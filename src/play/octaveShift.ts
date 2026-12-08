import { onKeyboard } from '../player/keyboard.ts';

export type Octave = -1 | 0 | 1;

/**
 * Plays every key `octave` octaves away (8va / 8vb). Remembers the pitch each
 * key started, so a key let go after the shift changed still stops its own note.
 */
export class OctaveShift {
  octave: Octave = 0;
  private readonly struck = new Map<number, number>();

  /** The pitch `key` sounds, or null when that falls off the 88 keys. */
  press(key: number): number | null {
    const pitch = key + 12 * this.octave;
    if (!onKeyboard(pitch)) return null;
    this.struck.set(key, pitch);
    return pitch;
  }

  /** The pitch `key` was sounding, or null when it sounded none. */
  release(key: number): number | null {
    const pitch = this.struck.get(key) ?? null;
    this.struck.delete(key);
    return pitch;
  }
}
