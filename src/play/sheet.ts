import type { TimeSignature } from './loops.ts';

/** Times on the sheet are in sixteenths from the downbeat of bar 1. */

const MIDDLE_C = 60;
export const LOWEST = 21;
export const HIGHEST = 108;

export interface SheetNote {
  id: string;
  pitch: number;
  start: number;
  length: number;
  /** spelt as the flat of the key above, not the sharp of the one below; black keys only */
  flat?: boolean;
}

export interface Sheet {
  bpm: number;
  signature: TimeSignature;
  /** sorted by start, then pitch; rests are the gaps */
  notes: SheetNote[];
}

export const EMPTY_SHEET: Sheet = { bpm: 90, signature: '4/4', notes: [] };

/** 1 is the treble staff, from middle C up; 2 the bass. */
export const staffOf = (pitch: number): 1 | 2 => (pitch >= MIDDLE_C ? 1 : 2);

export const isBlack = (pitch: number) => [1, 3, 6, 8, 10].includes(pitch % 12);

function units(signature: TimeSignature) {
  const [beats, unit] = signature.split('/').map(Number);
  return { beats, unit };
}

export function barLength(signature: TimeSignature): number {
  const { beats, unit } = units(signature);
  return (beats * 16) / unit;
}

/** A beat of 6/8 is a dotted quarter. */
export function beatLength(signature: TimeSignature): number {
  const { unit } = units(signature);
  return unit === 8 ? 6 : 16 / unit;
}

export const noteEnd = (note: SheetNote) => note.start + note.length;

/** Where the sheet's last note ends; 0 when it has none. */
export const sheetEnd = (sheet: Sheet) => Math.max(0, ...sheet.notes.map(noteEnd));

/** The bar line a new take starts on: after the bar the last note ends in. */
export function nextTakeStart(sheet: Sheet): number {
  const bar = barLength(sheet.signature);
  return Math.ceil(sheetEnd(sheet) / bar) * bar;
}

/**
 * Sorted, every note at least a sixteenth long and on the keyboard, and none running into the
 * next strike of its key: that strike ends it, and a second strike at the same time is dropped.
 */
function tidy(notes: SheetNote[]): SheetNote[] {
  const sorted = notes
    .map(({ flat, ...note }) => {
      const tidied = {
        ...note,
        pitch: Math.min(HIGHEST, Math.max(LOWEST, note.pitch)),
        start: Math.max(0, note.start),
        length: Math.max(1, note.length),
      };
      return flat && isBlack(tidied.pitch) ? { ...tidied, flat } : tidied;
    })
    .sort((a, b) => a.start - b.start || a.pitch - b.pitch);
  const kept: SheetNote[] = [];
  const lastOfKey = new Map<number, SheetNote>();
  for (const note of sorted) {
    const earlier = lastOfKey.get(note.pitch);
    if (earlier?.start === note.start) continue;
    if (earlier && noteEnd(earlier) > note.start) earlier.length = note.start - earlier.start;
    kept.push(note);
    lastOfKey.set(note.pitch, note);
  }
  return kept;
}

const withNotes = (sheet: Sheet, notes: SheetNote[]): Sheet => ({ ...sheet, notes: tidy(notes) });

/** Changes every note of `ids` at once. */
export const changeNotes = (sheet: Sheet, ids: string[], change: (note: SheetNote) => SheetNote) =>
  withNotes(sheet, sheet.notes.map((n) => (ids.includes(n.id) ? change(n) : n)));

const update = (sheet: Sheet, id: string, change: (note: SheetNote) => SheetNote) => changeNotes(sheet, [id], change);

/** An id no note of `sheet` has. */
export const nextId = (sheet: Sheet) => `n${Math.max(0, ...sheet.notes.map((n) => Number(n.id.slice(1)) || 0)) + 1}`;

export function addNote(sheet: Sheet, note: Omit<SheetNote, 'id'>): { sheet: Sheet; id: string } {
  const id = nextId(sheet);
  return { sheet: withNotes(sheet, [...sheet.notes, { ...note, id }]), id };
}

export const removeNotes = (sheet: Sheet, ids: string[]): Sheet => withNotes(sheet, sheet.notes.filter((n) => !ids.includes(n.id)));

export const removeNote = (sheet: Sheet, id: string): Sheet => removeNotes(sheet, [id]);

export const setPitch = (sheet: Sheet, id: string, pitch: number) => update(sheet, id, (n) => ({ ...n, pitch }));

export const setStart = (sheet: Sheet, id: string, start: number) => update(sheet, id, (n) => ({ ...n, start }));

export const setLength = (sheet: Sheet, id: string, length: number) => update(sheet, id, (n) => ({ ...n, length }));

/** The length with its dot added or taken off; null for one that cannot have a dot (a sixteenth, a whole). */
export function toggledDot(length: number): number | null {
  const toggled: Record<number, number> = { 2: 3, 4: 6, 8: 12, 3: 2, 6: 4, 12: 8 };
  return toggled[length] ?? null;
}

export const toggleFlat = (sheet: Sheet, id: string) => update(sheet, id, (n) => ({ ...n, flat: !n.flat }));

/** The note of the same key that starts just as `id` ends, which a tie would join it to. */
export function tieTarget(sheet: Sheet, id: string): SheetNote | undefined {
  const note = sheet.notes.find((n) => n.id === id);
  return note && sheet.notes.find((n) => n.pitch === note.pitch && n.start === noteEnd(note));
}

/** Joins `id` and the note it can be tied to into one. */
export function tie(sheet: Sheet, id: string): Sheet {
  const next = tieTarget(sheet, id);
  if (!next) return sheet;
  return update(removeNote(sheet, next.id), id, (n) => ({ ...n, length: n.length + next.length }));
}

/** Splits `id` in two at sixteenth `at`, inside it; the second part is a new note. */
export function untie(sheet: Sheet, id: string, at: number): Sheet {
  const note = sheet.notes.find((n) => n.id === id);
  if (!note || at <= note.start || at >= noteEnd(note)) return sheet;
  const second = { ...note, id: nextId(sheet), start: at, length: noteEnd(note) - at };
  return withNotes(sheet, [...sheet.notes.map((n) => (n === note ? { ...n, length: at - n.start } : n)), second]);
}

export const clearSheet = (sheet: Sheet): Sheet => ({ ...sheet, notes: [] });

/**
 * Empties sixteenths `from` to `to` on `staff`: a note starting before is cut at `from`, one
 * inside is removed, and one running past `to` keeps its part after `to`.
 */
export function clearSpan(sheet: Sheet, staff: 1 | 2, from: number, to: number): Sheet {
  let fresh = Number(nextId(sheet).slice(1));
  const notes = sheet.notes.flatMap((note) => {
    if (staffOf(note.pitch) !== staff || noteEnd(note) <= from || note.start >= to) return [note];
    const kept: SheetNote[] = [];
    if (note.start < from) kept.push({ ...note, length: from - note.start });
    if (noteEnd(note) > to) {
      kept.push({ ...note, id: note.start < from ? `n${fresh++}` : note.id, start: to, length: noteEnd(note) - to });
    }
    return kept;
  });
  return withNotes(sheet, notes);
}

/**
 * Puts `note` on the sheet as a dropped symbol does: into the chord of a note of its staff that
 * starts at the same time, or else in place of what that staff sounds for its length.
 */
export function placeNote(sheet: Sheet, note: Omit<SheetNote, 'id'>): { sheet: Sheet; id: string } {
  const staff = staffOf(note.pitch);
  const same = sheet.notes.find((n) => n.start === note.start && n.pitch === note.pitch);
  if (same) return { sheet: setLength(sheet, same.id, note.length), id: same.id };
  const chord = sheet.notes.some((n) => n.start === note.start && staffOf(n.pitch) === staff);
  return addNote(chord ? sheet : clearSpan(sheet, staff, note.start, note.start + note.length), note);
}

/** Notes copied off the sheet, their starts counted from the first of them; `span` runs to the last one's end. */
export interface Clip {
  span: number;
  /** how far into its bar the first note started, so a paste on a bar line keeps the notes' place in the bar */
  lead: number;
  notes: Omit<SheetNote, 'id'>[];
}

/** The notes of `ids` as a clip; null when none of them is on the sheet. */
export function copyNotes(sheet: Sheet, ids: string[]): Clip | null {
  const notes = sheet.notes.filter((n) => ids.includes(n.id));
  if (!notes.length) return null;
  const from = Math.min(...notes.map((n) => n.start));
  return {
    span: Math.max(...notes.map(noteEnd)) - from,
    lead: from % barLength(sheet.signature),
    notes: notes.map(({ id: _, ...note }) => ({ ...note, start: note.start - from })),
  };
}

/** Puts `clip` on the sheet from sixteenth `at`, in place of what its staves sound there; returns the new notes' ids. */
export function pasteClip(sheet: Sheet, clip: Clip, at: number): { sheet: Sheet; ids: string[] } {
  let next = sheet;
  for (const staff of new Set(clip.notes.map((n) => staffOf(n.pitch)))) next = clearSpan(next, staff, at, at + clip.span);
  const ids: string[] = [];
  for (const note of clip.notes) {
    const added = addNote(next, { ...note, start: at + note.start });
    next = added.sheet;
    ids.push(added.id);
  }
  return { sheet: next, ids };
}
