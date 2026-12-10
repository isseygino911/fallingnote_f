import { describe, expect, it } from 'vitest';
import type { LoopNote } from './loops.ts';
import { sheetLoop, trackSheet } from './trackSheet.ts';

/** A sixteenth at 192 ticks to the quarter, and a bar of 4/4. */
const UNIT = 48;
const BAR = 768;

const note = (tick: number, pitch: number, change: Partial<LoopNote> = {}): LoopNote => ({
  tick,
  duration: 192,
  pitch,
  drum: false,
  velocity: 0.6,
  ...change,
});

const sheetOf = (notes: LoopNote[]) => trackSheet(notes, 100, '4/4', UNIT);

describe('trackSheet', () => {
  it('writes each note on the nearest sixteenth, in order, with the tempo and meter', () => {
    const sheet = sheetOf([note(390, 64), note(10, 60, { duration: 100 })]);
    expect(sheet).toMatchObject({ bpm: 100, signature: '4/4' });
    expect(sheet.notes.map(({ pitch, start, length }) => [pitch, start, length])).toEqual([
      [60, 0, 2],
      [64, 8, 4],
    ]);
  });

  it('writes a very short note a sixteenth long, and leaves drum hits out', () => {
    const sheet = sheetOf([note(0, 60, { duration: 3 }), note(0, 2, { drum: true })]);
    expect(sheet.notes.map(({ pitch, length }) => [pitch, length])).toEqual([[60, 1]]);
  });

  it('gives a note the same id every time, and each note its own', () => {
    const notes = [note(0, 60), note(0, 64)];
    const first = sheetOf(notes).notes.map((n) => n.id);
    expect(sheetOf(notes).notes.map((n) => n.id)).toEqual(first);
    expect(new Set(first).size).toBe(2);
  });

  it('carries a flat spelling', () => {
    expect(sheetOf([note(0, 61, { flat: true })]).notes[0].flat).toBe(true);
  });
});

describe('sheetLoop', () => {
  it('keeps a note the edit left alone exactly as it was played', () => {
    const loose = note(10, 60);
    const loop = { bars: 1, notes: [loose, note(384, 64)] };
    const sheet = sheetOf(loop.notes);
    const edited = { ...sheet, notes: sheet.notes.map((n) => (n.pitch === 64 ? { ...n, pitch: 65 } : n)) };
    const next = sheetLoop(loop, edited, UNIT, BAR);
    expect(next.notes[0]).toBe(loose);
    expect(next.notes[1]).toMatchObject({ tick: 384, pitch: 65, velocity: 0.6 });
  });

  it('keeps the id of a changed note, so it stays selected', () => {
    const loop = { bars: 1, notes: [note(0, 60)] };
    const sheet = sheetOf(loop.notes);
    const next = sheetLoop(loop, { ...sheet, notes: [{ ...sheet.notes[0], start: 4 }] }, UNIT, BAR);
    expect(sheetOf(next.notes).notes[0]).toMatchObject({ id: sheet.notes[0].id, start: 4 });
  });

  it('writes a new note on the grid at the written strength', () => {
    const loop = { bars: 1, notes: [] };
    const next = sheetLoop(loop, { ...sheetOf([]), notes: [{ id: 'n900', pitch: 67, start: 6, length: 2 }] }, UNIT, BAR);
    expect(next.notes).toEqual([{ tick: 288, duration: 96, pitch: 67, drum: false, velocity: 0.8 }]);
    expect(sheetOf(next.notes).notes[0].id).toBe('n900');
  });

  it('never reuses the id of a note written on the sheet', () => {
    const next = sheetLoop({ bars: 1, notes: [] }, { ...sheetOf([]), notes: [{ id: 'n5000', pitch: 67, start: 0, length: 2 }] }, UNIT, BAR);
    const fresh = sheetOf([...next.notes, note(0, 40)]).notes.map((n) => n.id);
    expect(new Set(fresh).size).toBe(2);
    expect(fresh).not.toContain('n4999');
  });

  it('grows the loop to whole bars that hold the sheet, and never shrinks it', () => {
    const sheet = { ...sheetOf([]), notes: [{ id: 'n901', pitch: 60, start: 30, length: 4 }] };
    expect(sheetLoop({ bars: 1, notes: [] }, sheet, UNIT, BAR).bars).toBe(3);
    expect(sheetLoop({ bars: 5, notes: [] }, sheet, UNIT, BAR).bars).toBe(5);
  });

  it('drops a note the edit removed and keeps the drum hits', () => {
    const kick = note(0, 2, { drum: true });
    const loop = { bars: 1, notes: [kick, note(0, 60)] };
    expect(sheetLoop(loop, { ...sheetOf(loop.notes), notes: [] }, UNIT, BAR).notes).toEqual([kick]);
  });
});
