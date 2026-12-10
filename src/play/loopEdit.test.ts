import { describe, expect, it } from 'vitest';
import { PAD_COUNT } from './drumKits.ts';
import { addNote, moveNotes, removeNotes, resizeNote, setBars, setVelocity, snap } from './loopEdit.ts';
import type { Baked, LoopNote } from './loops.ts';
import { HIGHEST, LOWEST } from './sheet.ts';

const BAR = 768;

const piano = (change: Partial<LoopNote> = {}): LoopNote => ({
  tick: 0,
  duration: 192,
  pitch: 60,
  drum: false,
  velocity: 0.8,
  ...change,
});

const drum = (change: Partial<LoopNote> = {}): LoopNote => piano({ tick: 96, duration: 1, pitch: 3, drum: true, velocity: 1, ...change });

/** One bar: a piano note at 0, a piano note at 384 and a drum hit at 96. */
const LOOP: Baked = { bars: 1, notes: [piano(), piano({ tick: 384, pitch: 64 }), drum()] };

/** Runs an edit and checks it left its input untouched. */
function edit(loop: Baked, change: (loop: Baked) => Baked): Baked {
  const before = structuredClone(loop);
  const result = change(loop);
  expect(loop).toEqual(before);
  return result;
}

describe('snap', () => {
  it.each([
    [100, 96, 96],
    [150, 96, 192],
    [100, 0, 100],
    [100, 1, 100],
    [100.4, 0, 100],
  ])('snaps tick %f to grid %i as %i', (tick, grid, expected) => {
    expect(snap(tick, grid)).toBe(expected);
  });
});

describe('addNote', () => {
  it('appends the note and keeps the others in order', () => {
    const result = edit(LOOP, (loop) => addNote(loop, piano({ tick: 200, pitch: 70 }), BAR));
    expect(result.bars).toBe(1);
    expect(result.notes).toEqual([...LOOP.notes, piano({ tick: 200, pitch: 70 })]);
  });

  it.each([-1, BAR, BAR + 100])('leaves the loop as it was for a note at tick %i', (tick) => {
    expect(addNote(LOOP, piano({ tick }), BAR)).toBe(LOOP);
  });

  it('cuts a piano note to end at the end of the loop', () => {
    const result = addNote(LOOP, piano({ tick: 700, duration: 192 }), BAR);
    expect(result.notes.at(-1)).toMatchObject({ tick: 700, duration: 68 });
  });

  it('keeps the duration of a drum hit on the last tick', () => {
    const result = addNote(LOOP, drum({ tick: BAR - 1 }), BAR);
    expect(result.notes.at(-1)).toMatchObject({ tick: BAR - 1, duration: 1 });
  });
});

describe('moveNotes', () => {
  it('moves a note in time and pitch, and touches nothing else', () => {
    const result = edit(LOOP, (loop) => moveNotes(loop, [1], 96, 1, BAR));
    expect(result.notes[1]).toEqual(piano({ tick: 480, pitch: 65 }));
    expect(result.notes[0]).toBe(LOOP.notes[0]);
    expect(result.notes[2]).toBe(LOOP.notes[2]);
    expect(result.notes).toHaveLength(3);
  });

  it('moves several notes by the same amount', () => {
    const result = edit(LOOP, (loop) => moveNotes(loop, [0, 1], 96, -2, BAR));
    expect(result.notes.slice(0, 2)).toEqual([piano({ tick: 96, pitch: 58 }), piano({ tick: 480, pitch: 62 })]);
  });

  it('clamps the tick into the loop and cuts the duration to fit', () => {
    expect(moveNotes(LOOP, [1], -5000, 0, BAR).notes[1]).toMatchObject({ tick: 0 });
    expect(moveNotes(LOOP, [0], 5000, 0, BAR).notes[0]).toMatchObject({ tick: BAR - 1, duration: 1 });
    expect(moveNotes(LOOP, [0], 700, 0, BAR).notes[0]).toMatchObject({ tick: 700, duration: 68 });
  });

  it('clamps a piano pitch to the keyboard', () => {
    expect(moveNotes(LOOP, [0], 0, -100, BAR).notes[0].pitch).toBe(LOWEST);
    expect(moveNotes(LOOP, [0], 0, 100, BAR).notes[0].pitch).toBe(HIGHEST);
  });

  it('clamps a drum pitch to the pads', () => {
    expect(moveNotes(LOOP, [2], 0, -6, BAR).notes[2].pitch).toBe(0);
    expect(moveNotes(LOOP, [2], 0, 40, BAR).notes[2].pitch).toBe(PAD_COUNT - 1);
  });

  it('leaves the loop as it was when nothing moves', () => {
    expect(moveNotes(LOOP, [1], 0, 0, BAR)).toBe(LOOP);
  });
});

describe('setVelocity', () => {
  it('sets how hard the chosen notes are played, within 0–1', () => {
    const result = edit(LOOP, (loop) => setVelocity(loop, [0, 2], 0.3));
    expect(result.notes.map((note) => note.velocity)).toEqual([0.3, 0.8, 0.3]);
    expect(setVelocity(LOOP, [0], 4).notes[0].velocity).toBe(1);
  });

  it('leaves the loop as it was when the velocity is unchanged', () => {
    expect(setVelocity(LOOP, [0], 0.8)).toBe(LOOP);
  });
});

describe('resizeNote', () => {
  it('sets the duration', () => {
    const result = edit(LOOP, (loop) => resizeNote(loop, 0, 300, 0, BAR));
    expect(result.notes[0]).toEqual(piano({ duration: 300 }));
    expect(result.notes.slice(1)).toEqual(LOOP.notes.slice(1));
  });

  it('keeps it at least one tick, or one grid step', () => {
    expect(resizeNote(LOOP, 0, 0, 0, BAR).notes[0].duration).toBe(1);
    expect(resizeNote(LOOP, 0, 10, 96, BAR).notes[0].duration).toBe(96);
  });

  it('stops it at the end of the loop', () => {
    expect(resizeNote(LOOP, 1, 5000, 0, BAR).notes[1].duration).toBe(BAR - 384);
  });

  it('leaves a drum hit as it was', () => {
    expect(resizeNote(LOOP, 2, 300, 0, BAR)).toBe(LOOP);
  });

  it('leaves the loop as it was when the duration is unchanged', () => {
    expect(resizeNote(LOOP, 0, 192, 0, BAR)).toBe(LOOP);
  });
});

describe('removeNotes', () => {
  it('removes the notes and keeps the others in order', () => {
    const result = edit(LOOP, (loop) => removeNotes(loop, [0, 2]));
    expect(result.notes).toEqual([LOOP.notes[1]]);
  });

  it('leaves the loop as it was with none to remove', () => {
    expect(removeNotes(LOOP, [])).toBe(LOOP);
  });
});

describe('setBars', () => {
  const TWO_BARS: Baked = {
    bars: 2,
    notes: [piano(), piano({ tick: 700, duration: 192 }), piano({ tick: 800 })],
  };

  it('keeps every note when the loop grows', () => {
    const result = edit(LOOP, (loop) => setBars(loop, 2, BAR));
    expect(result).toEqual({ bars: 2, notes: LOOP.notes });
  });

  it('drops the notes past the end and cuts the rest to fit when it shrinks', () => {
    const result = edit(TWO_BARS, (loop) => setBars(loop, 1, BAR));
    expect(result).toEqual({ bars: 1, notes: [piano(), piano({ tick: 700, duration: 68 })] });
  });

  it('keeps at least one bar', () => {
    expect(setBars(TWO_BARS, 0, BAR).bars).toBe(1);
    expect(setBars(TWO_BARS, -3, BAR).bars).toBe(1);
  });

  it('leaves the loop as it was when the bars are unchanged', () => {
    expect(setBars(LOOP, 1, BAR)).toBe(LOOP);
    expect(setBars(LOOP, 0, BAR)).toBe(LOOP);
  });
});
