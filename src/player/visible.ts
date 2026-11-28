import type { Note } from '../shared/types.ts';

/** Index of the first note starting at or after `time` (notes sorted by start). */
export function firstNoteAtOrAfter(notes: Note[], time: number): number {
  let lo = 0;
  let hi = notes.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (notes[mid].t < time) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

export function longestNote(notes: Note[]): number {
  let max = 0;
  for (const note of notes) if (note.d > max) max = note.d;
  return max;
}

/**
 * Half-open index range [start, end) containing every note that overlaps the
 * time window [from, to). Notes are sorted by start only, so the range reaches
 * back by `maxDuration` and may include notes that already ended before
 * `from`; callers skip those.
 */
export function visibleRange(
  notes: Note[],
  from: number,
  to: number,
  maxDuration: number,
): [start: number, end: number] {
  return [firstNoteAtOrAfter(notes, from - maxDuration), firstNoteAtOrAfter(notes, to)];
}
