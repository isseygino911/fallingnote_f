/** Times here are transport ticks; `ppq` ticks make a quarter note. */

export const TIME_SIGNATURES = ['2/4', '3/4', '4/4', '6/8'] as const;
export type TimeSignature = (typeof TIME_SIGNATURES)[number];

export interface Meter {
  /** beats the metronome counts in a bar */
  beats: number;
  beatTicks: number;
  barTicks: number;
  /** beats (from 0) that are accented: the downbeat, and in 6/8 also beat 4 */
  accents: number[];
}

export function meter(signature: TimeSignature, ppq: number): Meter {
  const [beats, unit] = signature.split('/').map(Number);
  const beatTicks = (ppq * 4) / unit;
  // compound time (6/8) groups its eighths in threes
  const accents = unit === 8 ? [0, 3] : [0];
  return { beats, beatTicks, barTicks: beats * beatTicks, accents };
}

export const QUANTIZE = ['Off', '1/4', '1/8', '1/16'] as const;
export type Quantize = (typeof QUANTIZE)[number];

/** Grid step for `quantize`, in ticks; 0 when it is off. */
export function gridTicks(quantize: Quantize, ppq: number): number {
  return quantize === 'Off' ? 0 : (ppq * 4) / Number(quantize.slice(2));
}

/** One note or drum hit played while recording, in ticks. */
export interface Take {
  /** the MIDI pitch; for a drum hit, the pad (from 0) */
  pitch: number;
  drum: boolean;
  /** 0–1 */
  velocity: number;
  start: number;
  /** null while it still sounds */
  end: number | null;
}

/** One note or drum hit of a loop: `tick` from the loop's start. */
export interface LoopNote {
  tick: number;
  duration: number;
  /** the MIDI pitch; for a drum hit, the pad (from 0) */
  pitch: number;
  drum: boolean;
  velocity: number;
  /** written on the sheet as the flat of the key above, not the sharp of the one below; black keys only */
  flat?: boolean;
}

export interface Baked {
  bars: number;
  notes: LoopNote[];
}

/**
 * Turns what was played between `from` (a bar line) and `to` (when Done was
 * pressed) into a loop of whole bars. A note struck up to a sixteenth before
 * `from` counts as the downbeat. Starts snap to `grid` ticks (0 = no snap),
 * one snapped onto the loop's end wraps to its start. A note sounds until it
 * stopped, or until `to`, and never past the loop's end. Null when nothing
 * was played.
 */
export function bake(takes: Take[], from: number, to: number, barTicks: number, grid: number, ppq: number): Baked | null {
  const bars = Math.max(1, Math.ceil((to - from) / barTicks));
  const length = bars * barTicks;
  const early = ppq / 4;
  const notes: LoopNote[] = [];
  for (const take of takes) {
    if (take.start < from - early || take.start >= to) continue;
    // the clock's ticks are fractional; notes keep whole ones
    const at = Math.max(0, Math.round(take.start - from));
    const snapped = grid ? Math.round(at / grid) * grid : at;
    const tick = snapped >= length ? 0 : snapped;
    const sounded = Math.min(take.end ?? to, to) - Math.max(take.start, from);
    notes.push({
      tick,
      duration: Math.max(1, Math.min(Math.round(sounded), length - tick)),
      pitch: take.pitch,
      drum: take.drum,
      velocity: take.velocity,
    });
  }
  if (!notes.length) return null;
  notes.sort((a, b) => a.tick - b.tick);
  return { bars, notes };
}

/** The first bar line after `tick`. */
export const nextBar = (tick: number, barTicks: number) => (Math.floor(tick / barTicks) + 1) * barTicks;

/**
 * How long `note` rings with the sustain pedal down: to the next bar line, where
 * the pedal lifts, and never shorter than written.
 */
export const pedalled = (note: LoopNote, barTicks: number) => Math.max(note.duration, nextBar(note.tick, barTicks) - note.tick);
