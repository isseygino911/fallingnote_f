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

/** `note` without how far quantize moved it. */
const unquantized = ({ late: _, ...note }: LoopNote): LoopNote => note;

const same = (a: LoopNote, b: LoopNote) =>
  a.tick === b.tick && a.pitch === b.pitch && a.duration === b.duration && a.velocity === b.velocity;

/** The loop with the notes at `indices` changed by `change`; the same loop when none of them changed. */
function changed(loop: Baked, indices: number[], change: (note: LoopNote) => LoopNote): Baked {
  const notes = loop.notes.map((note, i) => {
    if (!indices.includes(i)) return note;
    const next = change(note);
    return same(note, next) ? note : next;
  });
  return notes.every((note, i) => note === loop.notes[i]) ? loop : { ...loop, notes };
}

export function addNote(loop: Baked, note: LoopNote, barTicks: number): Baked {
  const length = loop.bars * barTicks;
  if (note.tick < 0 || note.tick >= length) return loop;
  return { ...loop, notes: [...loop.notes, fitted(note, length)] };
}

/** Moves the notes at `indices` together, by `ticks` in time and `pitches` rows up; each stays inside the loop. */
export function moveNotes(loop: Baked, indices: number[], ticks: number, pitches: number, barTicks: number): Baked {
  return changed(loop, indices, (note) =>
    // a note moved in time by hand is played where it is put: what quantize remembered of it goes
    fitted({ ...(ticks ? unquantized(note) : note), tick: note.tick + ticks, pitch: note.pitch + pitches }, loop.bars * barTicks),
  );
}

export function resizeNote(loop: Baked, index: number, duration: number, grid: number, barTicks: number): Baked {
  const note = loop.notes[index];
  if (note.drum) return loop;
  return changed(loop, [index], () => fitted({ ...note, duration: Math.max(duration, grid, 1) }, loop.bars * barTicks));
}

/** How hard the notes at `indices` are played, 0–1. */
export const setVelocity = (loop: Baked, indices: number[], velocity: number): Baked =>
  changed(loop, indices, (note) => ({ ...note, velocity: clamp(velocity, 0, 1) }));

export const removeNotes = (loop: Baked, indices: number[]): Baked =>
  indices.length ? { ...loop, notes: loop.notes.filter((_, i) => !indices.includes(i)) } : loop;

/** A longer or shorter loop; notes that start past the new end go. */
export function setBars(loop: Baked, bars: number, barTicks: number): Baked {
  const next = Math.max(1, Math.round(bars));
  if (next === loop.bars) return loop;
  const length = next * barTicks;
  return { bars: next, notes: loop.notes.filter((n) => n.tick < length).map((n) => fitted(n, length)) };
}

/** Sixteenth-note steps in a bar of `signature`: 16 in 4/4, 12 in 3/4 and 6/8. */
export function barSteps(signature: string): number {
  const [beats, unit] = signature.split('/').map(Number);
  return (beats * 16) / unit;
}

/** The step, counted from the loop's start, a hit at `tick` falls in. */
export const stepOf = (tick: number, stepTicks: number) => Math.floor(tick / stepTicks);

/**
 * A drum loop with step `step` of `pad` switched `on`: a hit put on the step's
 * start at `velocity` when it has none, or every hit in the step taken out.
 * The same loop when the step is as asked already.
 */
export function setStep(loop: Baked, pad: number, step: number, stepTicks: number, on: boolean, velocity: number): Baked {
  const inStep = (note: LoopNote) => note.drum && note.pitch === pad && stepOf(note.tick, stepTicks) === step;
  if (loop.notes.some(inStep) === on) return loop;
  if (!on) return { ...loop, notes: loop.notes.filter((note) => !inStep(note)) };
  return { ...loop, notes: [...loop.notes, { tick: step * stepTicks, duration: 1, pitch: pad, drum: true, velocity }] };
}
