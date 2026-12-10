/**
 * The computer keyboard as a piano, an octave and a bit from C: the home row
 * is the white keys and the row above it the black keys between them, by
 * `KeyboardEvent.code`, in semitones above C.
 */
const SEMITONES: Record<string, number> = {
  KeyA: 0,
  KeyW: 1,
  KeyS: 2,
  KeyE: 3,
  KeyD: 4,
  KeyF: 5,
  KeyT: 6,
  KeyG: 7,
  KeyY: 8,
  KeyH: 9,
  KeyU: 10,
  KeyJ: 11,
  KeyK: 12,
  KeyO: 13,
  KeyL: 14,
  KeyP: 15,
  Semicolon: 16,
};

/** The computer keys that are piano keys, lowest first. */
export const TYPED_CODES = Object.keys(SEMITONES);

/** The keys that move the typed octave down and up. */
export const OCTAVE_KEYS: Record<string, -1 | 1> = { KeyZ: -1, KeyX: 1 };

/** The lowest and highest octave the typed keys reach, as in C1 and C7; they start at C4. */
export const MIN_TYPED_OCTAVE = 1;
export const MAX_TYPED_OCTAVE = 7;
export const DEFAULT_TYPED_OCTAVE = 4;

/** The MIDI pitch the computer key `code` plays with the A key on the C of `octave`; null when it is not a piano key. */
export function typedPitch(code: string, octave: number): number | null {
  const semitones = SEMITONES[code];
  return semitones === undefined ? null : 12 * (octave + 1) + semitones;
}

/** `octave` moved by `step`, kept within what the typed keys reach. */
export const typedOctave = (octave: number, step: -1 | 1) => Math.max(MIN_TYPED_OCTAVE, Math.min(MAX_TYPED_OCTAVE, octave + step));

const STORE_KEY = 'tonika.typing';

/** Whether the user turned typing the piano on or off; null when they never chose. */
export function loadTyping(storage: Storage): boolean | null {
  const saved = storage.getItem(STORE_KEY);
  return saved === 'on' ? true : saved === 'off' ? false : null;
}

export const saveTyping = (storage: Storage, on: boolean) => storage.setItem(STORE_KEY, on ? 'on' : 'off');
