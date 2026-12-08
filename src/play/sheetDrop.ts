import type { TimeSignature } from './loops.ts';
import { writtenName } from './notation.ts';
import { barLength, beatLength } from './sheet.ts';

/** Semitones above C of each white key, C to B. */
const WHITE = [0, 2, 4, 5, 7, 9, 11];
/** The white key on each staff's bottom line, counted in white keys from C-1: E4 and G2. */
const BOTTOM_LINE = { 1: 5 * 7 + 2, 2: 3 * 7 + 4 } as const;

/** The white key `steps` lines-and-spaces above `staff`'s bottom line; below it when negative. */
export function staffPitch(staff: 1 | 2, steps: number): number {
  const white = BOTTOM_LINE[staff] + steps;
  const octave = Math.floor(white / 7);
  return octave * 12 + WHITE[white - octave * 7];
}

/** A time in a bar and where it is drawn across the page. */
export interface Anchor {
  at: number;
  x: number;
}

/** Where time `at` is drawn: between the anchors around it, or at the nearer end beyond them. */
export function xAt(at: number, anchors: Anchor[]): number {
  const sorted = [...anchors].sort((a, b) => a.at - b.at);
  const after = sorted.findIndex((a) => a.at >= at);
  if (after === -1) return sorted[sorted.length - 1].x;
  if (after === 0) return sorted[0].x;
  const [left, right] = [sorted[after - 1], sorted[after]];
  return left.x + ((at - left.at) / (right.at - left.at)) * (right.x - left.x);
}

/** The time on the `grid` from `from` up to, not including, `to` that is drawn nearest `x`. */
export function nearestTime(x: number, anchors: Anchor[], from: number, to: number, grid: number): number {
  let best = from;
  for (let at = from; at < to; at += grid) {
    if (Math.abs(xAt(at, anchors) - x) < Math.abs(xAt(best, anchors) - x)) best = at;
  }
  return best;
}

/** Says where a drop lands, such as "E4 · bar 3 · beat 2" or "beat 2.5" between beats. */
export function dropLabel(pitch: number, at: number, signature: TimeSignature): string {
  const bar = barLength(signature);
  const beat = Number(((at % bar) / beatLength(signature) + 1).toFixed(2));
  return `${writtenName(pitch)} · bar ${Math.floor(at / bar) + 1} · beat ${beat}`;
}
