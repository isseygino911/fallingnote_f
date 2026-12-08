import { PAD_COUNT } from './drumKits.ts';
import type { Baked, LoopNote } from './loops.ts';
import { HIGHEST, LOWEST } from './sheet.ts';

/**
 * Edits of a loop's notes, by index, as the piano roll makes them. Each gives
 * a new loop, or the same one when nothing changed, so it is no undo step.
 */

export const snap = (tick: number, grid: number) => (grid > 1 ? Math.round(tick / grid) * grid : Math.round(tick));

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

/** A note kept inside the loop: on a pitch it can have, and ending by the loop's end. */
function fitted(note: LoopNote, length: number): LoopNote {
  const tick = clamp(note.tick, 0, length - 1);
  return {
    ...note,
    tick,
    pitch: note.drum ? clamp(note.pitch, 0, PAD_COUNT - 1) : clamp(note.pitch, LOWEST, HIGHEST),
    duration: note.drum ? note.duration : clamp(note.duration, 1, length - tick),
  };
}

const replaced = (loop: Baked, index: number, note: LoopNote): Baked => {
  const old = loop.notes[index];
  if (old.tick === note.tick && old.pitch === note.pitch && old.duration === note.duration) return loop;
  return { ...loop, notes: loop.notes.map((n, i) => (i === index ? note : n)) };
};

export function addNote(loop: Baked, note: LoopNote, barTicks: number): Baked {
  const length = loop.bars * barTicks;
  if (note.tick < 0 || note.tick >= length) return loop;
  return { ...loop, notes: [...loop.notes, fitted(note, length)] };
}

export function moveNote(loop: Baked, index: number, tick: number, pitch: number, barTicks: number): Baked {
  return replaced(loop, index, fitted({ ...loop.notes[index], tick, pitch }, loop.bars * barTicks));
}

export function resizeNote(loop: Baked, index: number, duration: number, grid: number, barTicks: number): Baked {
  const note = loop.notes[index];
  if (note.drum) return loop;
  return replaced(loop, index, fitted({ ...note, duration: Math.max(duration, grid, 1) }, loop.bars * barTicks));
}

export const removeNote = (loop: Baked, index: number): Baked => ({
  ...loop,
  notes: loop.notes.filter((_, i) => i !== index),
});

/** A longer or shorter loop; notes that start past the new end go. */
export function setBars(loop: Baked, bars: number, barTicks: number): Baked {
  const next = Math.max(1, Math.round(bars));
  if (next === loop.bars) return loop;
  const length = next * barTicks;
  return { bars: next, notes: loop.notes.filter((n) => n.tick < length).map((n) => fitted(n, length)) };
}
