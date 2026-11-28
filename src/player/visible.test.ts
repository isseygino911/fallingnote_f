import { describe, expect, it } from 'vitest';
import type { Note } from '../shared/types.ts';
import { firstNoteAtOrAfter, longestNote, visibleRange } from './visible.ts';

const note = (t: number, d = 0.5): Note => ({ t, d, p: 60, v: 0.8 });
const notes = [note(0), note(1), note(1), note(2, 4), note(5), note(9)];

describe('firstNoteAtOrAfter', () => {
  it('finds the first note starting at or after a time', () => {
    expect(firstNoteAtOrAfter(notes, 0)).toBe(0);
    expect(firstNoteAtOrAfter(notes, 0.5)).toBe(1);
    expect(firstNoteAtOrAfter(notes, 2)).toBe(3);
    expect(firstNoteAtOrAfter(notes, 5.01)).toBe(5);
  });

  it('returns the first of several notes sharing a start time', () => {
    expect(firstNoteAtOrAfter(notes, 1)).toBe(1);
  });

  it('handles times outside the song and an empty song', () => {
    expect(firstNoteAtOrAfter(notes, -3)).toBe(0);
    expect(firstNoteAtOrAfter(notes, 100)).toBe(notes.length);
    expect(firstNoteAtOrAfter([], 1)).toBe(0);
  });
});

describe('longestNote', () => {
  it('is the largest duration, 0 for no notes', () => {
    expect(longestNote(notes)).toBe(4);
    expect(longestNote([])).toBe(0);
  });
});

describe('visibleRange', () => {
  const range = (from: number, to: number) => visibleRange(notes, from, to, longestNote(notes));

  it('excludes notes starting at or after the end of the window', () => {
    expect(range(0, 2)[1]).toBe(3);
    expect(range(0, 2.01)[1]).toBe(4);
  });

  it('reaches back far enough to include a long note still sounding', () => {
    const [start, end] = range(5.5, 8.5);
    const visible = notes.slice(start, end);
    expect(visible).toContain(notes[3]); // t=2, d=4 is still held at 5.5
    expect(visible).toContain(notes[4]);
    expect(visible).not.toContain(notes[5]);
  });

  it('contains every note overlapping the window, for any window', () => {
    for (let from = -1; from < 11; from += 0.25) {
      const to = from + 3;
      const [start, end] = range(from, to);
      notes.forEach((n, i) => {
        const overlaps = n.t < to && n.t + n.d > from;
        if (overlaps) expect(i >= start && i < end).toBe(true);
      });
    }
  });

  it('is empty past the end of the song', () => {
    const [start, end] = range(50, 53);
    expect(start).toBe(end);
  });
});
