import { describe, expect, it } from 'vitest';
import { soundingDurations } from './sustain.ts';

const note = (t: number, d: number, p = 60) => ({ t, d, p, v: 0.8 });

describe('soundingDurations', () => {
  it('keeps the key duration when no pedal is down at the release', () => {
    const notes = [note(0, 1), note(5, 0.5, 64)];
    expect(soundingDurations(notes, [])).toEqual([1, 0.5]);
    // pedal lifted before the first release, pressed after the second
    expect(soundingDurations(notes, [{ t: 0, d: 0.5 }, { t: 6, d: 2 }])).toEqual([1, 0.5]);
  });

  it('rings until the pedal comes up when the key is released under it', () => {
    expect(soundingDurations([note(1, 0.5)], [{ t: 0, d: 4 }])).toEqual([3]);
  });

  it('uses the pedal that is down at the release, not a later one', () => {
    const pedals = [{ t: 0, d: 2 }, { t: 2.1, d: 5 }];
    expect(soundingDurations([note(1, 0.5)], pedals)).toEqual([1]);
  });

  it('stops a ringing note when the same pitch is struck again', () => {
    const notes = [note(1, 0.5), note(1.2, 0.5, 67), note(2.5, 0.5)];
    expect(soundingDurations(notes, [{ t: 0, d: 4 }])).toEqual([1.5, 2.8, 1.5]);
  });

  it('leaves a note alone when the same pitch is struck before its key is up', () => {
    const notes = [note(1, 1), note(1.5, 0.2)];
    expect(soundingDurations(notes, [{ t: 0, d: 1.9 }])[0]).toBe(1);
  });

  it('caps a pedalled note at twelve seconds', () => {
    expect(soundingDurations([note(1, 0.5)], [{ t: 0, d: 60 }])).toEqual([12]);
  });

  it('never shortens a key held longer than the cap', () => {
    expect(soundingDurations([note(0, 15)], [{ t: 0, d: 60 }])).toEqual([15]);
  });
});
