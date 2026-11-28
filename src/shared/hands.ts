import type { Note } from './types.ts';

export type Hand = 'L' | 'R';

const MIDDLE_C = 60;
/** Widest stretch one hand is expected to hold at once: a tenth, in semitones. */
const HAND_SPAN = 16;
/** Seconds either side of a note examined for a gap between the hands. */
const CONTEXT = 1;
/** Seconds either side of a note over which the split point is steadied. */
const SMOOTHING = 2;
/** Smallest pitch gap, in semitones, that can separate the hands. */
const MIN_GAP = 3;
/** Seconds either side of a note that tell where the hands lie in its passage. */
const PASSAGE = 8;
/** Score a gap loses per semitone it lies from where the split is expected. */
const ANCHOR_PULL = 1;
/** Semitones a lone line's average must pass the split by before it changes hands. */
const HYSTERESIS = 3;

const ascending = (a: number, b: number) => a - b;

function median(values: number[]): number {
  const sorted = [...values].sort(ascending);
  const mid = sorted.length >> 1;
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

/** Semitones by which the pitches on either side of `split` exceed one hand's span. */
function overstretch(pitches: number[], split: number): number {
  const lower = pitches.filter((p) => p < split);
  const upper = pitches.filter((p) => p >= split);
  const excess = (side: number[]) =>
    side.length ? Math.max(0, side[side.length - 1] - side[0] - HAND_SPAN) : 0;
  return excess(lower) + excess(upper);
}

/**
 * The pitch that separates the hands around one note, or null when everything
 * nearby fits in a single hand. `context` holds the pitches sounding within
 * CONTEXT seconds, `together` those sounding at the note's onset; both
 * ascending. Of the gaps wide enough, the widest wins, less its distance from
 * `anchor` (by default the middle of the sounding range).
 */
function localSplit(context: number[], together: number[], anchor: number | null): number | null {
  const lowest = context[0];
  const highest = context[context.length - 1];
  if (highest - lowest <= HAND_SPAN) return null;
  const pull = anchor ?? (lowest + highest) / 2;
  let best: number | null = null;
  let bestScore = -Infinity;
  for (let i = 1; i < context.length; i++) {
    const gap = context[i] - context[i - 1];
    if (gap < MIN_GAP) continue;
    const split = (context[i] + context[i - 1]) / 2;
    const score = gap - ANCHOR_PULL * Math.abs(split - pull) - overstretch(together, split);
    if (score > bestScore) {
      bestScore = score;
      best = split;
    }
  }
  return best;
}

/** For each note, the split point found around it (null where there is none). */
function localSplits(notes: Note[], anchors: (number | null)[]): (number | null)[] {
  /** notes that may still overlap the context window, in start order */
  let open: Note[] = [];
  let next = 0;
  return notes.map((note, i) => {
    while (next < notes.length && notes[next].t <= note.t + CONTEXT) open.push(notes[next++]);
    open = open.filter((other) => other.t + other.d >= note.t - CONTEXT);
    const context = open.map((other) => other.p).sort(ascending);
    const together = open
      .filter((other) => other.t <= note.t && other.t + other.d > note.t)
      .map((other) => other.p)
      .sort(ascending);
    return localSplit(context, together, anchors[i]);
  });
}

/** For each note, the median of the splits found within `window` seconds of it. */
function steadied(notes: Note[], local: (number | null)[], window: number): (number | null)[] {
  const found = notes.flatMap((note, i) => (local[i] === null ? [] : [{ t: note.t, split: local[i] }]));
  let start = 0;
  let end = 0;
  return notes.map((note) => {
    while (end < found.length && found[end].t <= note.t + window) end++;
    while (start < end && found[start].t < note.t - window) start++;
    return start < end ? median(found.slice(start, end).map((f) => f.split)) : null;
  });
}

/**
 * Hands for notes[from, to), a stretch with no split anywhere near it: one
 * line or one hand's worth of notes. It goes to the side of `reference` its
 * running average lies on, and changes hands only when that average moves
 * clearly past the reference.
 */
function assignLine(notes: Note[], from: number, to: number, reference: number, hands: Hand[]) {
  let hand: Hand | null = null;
  let start = from;
  let end = from;
  let sum = 0;
  for (let i = from; i < to; i++) {
    while (end < to && notes[end].t <= notes[i].t + SMOOTHING) sum += notes[end++].p;
    while (notes[start].t < notes[i].t - SMOOTHING) sum -= notes[start++].p;
    const average = sum / (end - start);
    if (hand === null) hand = average >= reference ? 'R' : 'L';
    else if (average > reference + HYSTERESIS) hand = 'R';
    else if (average < reference - HYSTERESIS) hand = 'L';
    hands[i] = hand;
  }
}

/**
 * Guesses which hand plays each note (same order as `notes`, which are sorted
 * by start). Around every note it looks for the pitch gap that separates the
 * two hands, steadies that split point over neighbouring moments, and puts
 * notes below it in the left hand. A stretch with no such gap is a single line
 * and stays in one hand, judged against the nearest split or, when the piece
 * has none, middle C.
 */
export function assignHands(notes: Note[]): Hand[] {
  // a first pass finds where the hands lie over each longer passage; the second
  // looks for the gap nearest to that, so the split does not follow every bass note
  const passage = steadied(notes, localSplits(notes, notes.map(() => null)), PASSAGE);
  const splits = steadied(notes, localSplits(notes, passage), SMOOTHING);

  const hands = new Array<Hand>(notes.length);
  for (let i = 0; i < notes.length; i++) {
    const split = splits[i];
    if (split !== null) {
      hands[i] = notes[i].p < split ? 'L' : 'R';
      continue;
    }
    let to = i;
    while (to < notes.length && splits[to] === null) to++;
    // the split nearest in time on either side of the line
    const before = i > 0 ? splits[i - 1] : null;
    const after = to < notes.length ? splits[to] : null;
    const nearer =
      before !== null && after !== null
        ? notes[i].t - notes[i - 1].t <= notes[to].t - notes[to - 1].t
          ? before
          : after
        : (before ?? after);
    assignLine(notes, i, to, nearer ?? MIDDLE_C, hands);
    i = to - 1;
  }
  return hands;
}
