import type { Baked, LoopNote, TimeSignature } from './loops.ts';
import type { Sheet, SheetNote } from './sheet.ts';
import { sheetEnd } from './sheet.ts';

/** How hard a note written on the sheet is played. */
const WRITTEN_VELOCITY = 0.8;

/** Each track note's id on the sheet, kept while the note is, so a selection outlives an edit. */
const ids = new WeakMap<LoopNote, string>();
let lastId = 0;

function idOf(note: LoopNote): string {
  let id = ids.get(note);
  if (!id) {
    id = `n${++lastId}`;
    ids.set(note, id);
  }
  return id;
}

/** A track note as the sheet writes it: on the nearest sixteenth, at least one long. `unit` is a sixteenth in ticks. */
const written = (note: LoopNote, unit: number): SheetNote => ({
  id: idOf(note),
  pitch: note.pitch,
  start: Math.round(note.tick / unit),
  length: Math.max(1, Math.round(note.duration / unit)),
  ...(note.flat && { flat: true }),
});

const same = (a: SheetNote, b: SheetNote) => a.pitch === b.pitch && a.start === b.start && a.length === b.length && !a.flat === !b.flat;

/** A track's notes as a sheet from the start of its clip; its drum hits are not written. */
export function trackSheet(notes: LoopNote[], bpm: number, signature: TimeSignature, unit: number): Sheet {
  return {
    bpm,
    signature,
    notes: notes
      .filter((note) => !note.drum)
      .map((note) => written(note, unit))
      .sort((a, b) => a.start - b.start || a.pitch - b.pitch),
  };
}

/**
 * The track's loop once its sheet has been edited to `sheet`. A note the edit left alone stays as
 * it was played, off the grid and at its own strength; a changed or new one is as written. The
 * loop grows to whole bars that hold the sheet, never shrinks, and keeps its drum hits.
 */
export function sheetLoop(loop: Baked, sheet: Sheet, unit: number, barTicks: number): Baked {
  const played = new Map(loop.notes.filter((note) => !note.drum).map((note) => [idOf(note), note]));
  const notes = sheet.notes.map((next) => {
    const old = played.get(next.id);
    if (old && same(written(old, unit), next)) return old;
    const note: LoopNote = {
      tick: next.start * unit,
      duration: next.length * unit,
      pitch: next.pitch,
      drum: false,
      velocity: old?.velocity ?? WRITTEN_VELOCITY,
      ...(next.flat && { flat: true }),
    };
    ids.set(note, next.id);
    lastId = Math.max(lastId, Number(next.id.slice(1)) || 0);
    return note;
  });
  return {
    bars: Math.max(loop.bars, Math.ceil((sheetEnd(sheet) * unit) / barTicks)),
    notes: [...notes, ...loop.notes.filter((note) => note.drum)].sort((a, b) => a.tick - b.tick),
  };
}
