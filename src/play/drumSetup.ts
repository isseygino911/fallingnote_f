import type { Kit, PadSound } from './drumKits.ts';
import { isPadSound, KITS, kitPads, PAD_COUNT } from './drumKits.ts';

/** The computer keyboard as drawn while setting up keys: `KeyboardEvent.code`s, row by row. */
export const KEY_ROWS = [
  ['Digit1', 'Digit2', 'Digit3', 'Digit4', 'Digit5', 'Digit6', 'Digit7', 'Digit8', 'Digit9', 'Digit0'],
  ['KeyQ', 'KeyW', 'KeyE', 'KeyR', 'KeyT', 'KeyY', 'KeyU', 'KeyI', 'KeyO', 'KeyP'],
  ['KeyA', 'KeyS', 'KeyD', 'KeyF', 'KeyG', 'KeyH', 'KeyJ', 'KeyK', 'KeyL', 'Semicolon'],
  ['KeyZ', 'KeyX', 'KeyC', 'KeyV', 'KeyB', 'KeyN', 'KeyM', 'Comma', 'Period', 'Slash'],
];
const KEY_CODES = KEY_ROWS.flat();

const PUNCTUATION: Record<string, string> = { Semicolon: ';', Comma: ',', Period: '.', Slash: '/' };

/** "KeyA" → "A", "Digit1" → "1", "Semicolon" → ";". */
export const keyLabel = (code: string) => PUNCTUATION[code] ?? code.replace(/^(Key|Digit)/, '');

/** Where each pad's sound comes from and what plays it. Pads 1–4 are the bottom row, 5–8 the top. */
export interface DrumSetup {
  /** the kit last picked for all pads */
  kit: Kit;
  pads: PadSound[];
  /** the computer key (`KeyboardEvent.code`) for each pad, or null */
  keys: (string | null)[];
  /** the MIDI note learned for each pad, or null */
  notes: (number | null)[];
}

/** General MIDI drum notes for the default pads: kick, snare, closed hat, open hat, clap, low tom, high tom, crash. */
export const GM_NOTES = [36, 38, 42, 46, 39, 45, 50, 49];
/** MIDI channel 10, counted from 0: General MIDI's drum channel. */
export const DRUM_CHANNEL = 9;

export const DEFAULT_SETUP: DrumSetup = {
  kit: 'TR-808',
  pads: kitPads('TR-808'),
  keys: ['KeyA', 'KeyS', 'KeyD', 'KeyF', 'KeyQ', 'KeyW', 'KeyE', 'KeyR'],
  notes: Array<null>(PAD_COUNT).fill(null),
};

/** Every pad takes the kit's own sound for it. */
export const withKit = (setup: DrumSetup, kit: Kit): DrumSetup => ({ ...setup, kit, pads: kitPads(kit) });

export const withSound = (setup: DrumSetup, pad: number, sound: PadSound): DrumSetup => ({
  ...setup,
  pads: setup.pads.map((old, i) => (i === pad ? sound : old)),
});

/** Gives `pad` the key, taking it from any other pad that had it. */
export const withKey = (setup: DrumSetup, pad: number, code: string): DrumSetup => ({
  ...setup,
  keys: setup.keys.map((old, i) => (i === pad ? code : old === code ? null : old)),
});

/** Gives `pad` the MIDI note, taking it from any other pad that had it. */
export const withNote = (setup: DrumSetup, pad: number, note: number): DrumSetup => ({
  ...setup,
  notes: setup.notes.map((old, i) => (i === pad ? note : old === note ? null : old)),
});

/** The pad a computer key plays, or null. */
export const padForKey = (setup: DrumSetup, code: string): number | null => {
  const pad = setup.keys.indexOf(code);
  return pad < 0 ? null : pad;
};

/**
 * The pad a MIDI note plays, or null when it is a piano note. A learned note
 * plays its pad on any channel; on the drum channel the General MIDI notes
 * play the default pads.
 */
export function padForMidi(setup: DrumSetup, channel: number, note: number): number | null {
  const learned = setup.notes.indexOf(note);
  if (learned >= 0) return learned;
  if (channel !== DRUM_CHANNEL) return null;
  const gm = GM_NOTES.indexOf(note);
  return gm < 0 ? null : gm;
}

/** Every drum-channel note is a drum, even one no pad plays. */
export const isDrumNote = (setup: DrumSetup, channel: number, note: number) =>
  channel === DRUM_CHANNEL || setup.notes.includes(note);

const STORAGE_KEY = 'tonika.drums';

const isSetup = (value: unknown): value is DrumSetup => {
  const setup = value as DrumSetup;
  const eight = (list: unknown) => Array.isArray(list) && list.length === PAD_COUNT;
  return (
    typeof setup === 'object' &&
    setup !== null &&
    Object.hasOwn(KITS, setup.kit) &&
    eight(setup.pads) &&
    setup.pads.every(isPadSound) &&
    eight(setup.keys) &&
    setup.keys.every((key) => key === null || KEY_CODES.includes(key)) &&
    eight(setup.notes) &&
    setup.notes.every((note) => note === null || (Number.isInteger(note) && note >= 0 && note <= 127))
  );
};

/** The setup saved in `storage`; the default when there is none or it is not one. */
export function loadSetup(storage: Storage): DrumSetup {
  try {
    const saved: unknown = JSON.parse(storage.getItem(STORAGE_KEY) ?? 'null');
    return isSetup(saved) ? saved : DEFAULT_SETUP;
  } catch {
    return DEFAULT_SETUP;
  }
}

export function saveSetup(storage: Storage, setup: DrumSetup) {
  storage.setItem(STORAGE_KEY, JSON.stringify(setup));
}
