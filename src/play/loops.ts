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

/** How far through each beat its off-beat eighth is played, in percent: 50 is straight, 67 a triplet's swing. */
export const SWINGS = [50, 56, 62, 67] as const;
export type Swing = (typeof SWINGS)[number];
export const SWING_LABELS: Record<Swing, string> = { 50: 'Off', 56: 'Light', 62: 'Medium', 67: 'Heavy' };

/**
 * How many ticks later a note at `tick` is heard with `swing`: each quarter note's first half is
 * stretched to `swing` percent of it and its second half squeezed into the rest, so the off-beat
 * eighth comes late and what lies between keeps its order. Never negative; 0 on the beat. Only a
 * meter counted in quarters swings.
 */
export function swingDelay(tick: number, ppq: number, swing: Swing, signature: TimeSignature): number {
  if (swing === 50 || !signature.endsWith('/4')) return 0;
  const into = (((tick % ppq) + ppq) % ppq) / ppq;
  const ratio = swing / 100;
  const heard = into < 0.5 ? into * 2 * ratio : ratio + (into - 0.5) * 2 * (1 - ratio);
  return Math.round((heard - into) * ppq);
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
  /**
   * how far after `tick` it was played, in ticks (negative for before), when quantize moved it there;
   * kept so the timing as played can be brought back or snapped to another grid
   */
  late?: number;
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
 * `from` counts as the downbeat. Starts snap to `grid` ticks (0 = no snap), each
 * note keeping how far that moved it as `late`,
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
      // where it was played, as far as the snap moved it
      ...(snapped !== at && { late: at - snapped }),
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
