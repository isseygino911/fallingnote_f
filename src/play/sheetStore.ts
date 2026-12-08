import { MAX_BPM, MIN_BPM } from './looper.ts';
import { TIME_SIGNATURES } from './loops.ts';
import type { Sheet, SheetNote } from './sheet.ts';
import { EMPTY_SHEET } from './sheet.ts';

const STORAGE_KEY = 'tonika.sheet';

export const whole = (value: unknown, min: number, max = Infinity) =>
  Number.isInteger(value) && (value as number) >= min && (value as number) <= max;

const isNote = (value: unknown): value is SheetNote => {
  const note = value as SheetNote;
  return (
    typeof note === 'object' &&
    note !== null &&
    typeof note.id === 'string' &&
    /^n\d+$/.test(note.id) &&
    whole(note.pitch, 21, 108) &&
    whole(note.start, 0) &&
    whole(note.length, 1) &&
    (note.flat === undefined || typeof note.flat === 'boolean')
  );
};

const isSheet = (value: unknown): value is Sheet => {
  const sheet = value as Sheet;
  return (
    typeof sheet === 'object' &&
    sheet !== null &&
    whole(sheet.bpm, MIN_BPM, MAX_BPM) &&
    TIME_SIGNATURES.includes(sheet.signature) &&
    Array.isArray(sheet.notes) &&
    sheet.notes.every(isNote)
  );
};

/** The sheet saved in `storage`; an empty one when there is none or it is not a sheet. */
export function loadSheet(storage: Storage): Sheet {
  try {
    const saved: unknown = JSON.parse(storage.getItem(STORAGE_KEY) ?? 'null');
    return isSheet(saved) ? saved : EMPTY_SHEET;
  } catch {
    return EMPTY_SHEET;
  }
}

export function saveSheet(storage: Storage, sheet: Sheet) {
  storage.setItem(STORAGE_KEY, JSON.stringify(sheet));
}
