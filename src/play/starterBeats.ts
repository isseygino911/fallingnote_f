import type { Baked, LoopNote } from './loops.ts';

/** How hard a starter beat's hats are hit, and its other drums. */
const SOFT = 0.6;
const HARD = 0.9;

/**
 * The drums a starter beat plays: how each is told among the pads' names, and the pad it has in
 * a kit as it comes (kick, snare, closed hat, open hat, clap), for when no pad is named so.
 */
const DRUMS = {
  kick: { named: /^kick/i, pad: 0 },
  snare: { named: /^snare/i, pad: 1 },
  hat: { named: /hi-hat closed/i, pad: 2 },
  openHat: { named: /hi-hat open/i, pad: 3 },
  clap: { named: /^clap/i, pad: 4 },
} as const;

type Drum = keyof typeof DRUMS;

/** The pad that plays `drum` among pads named `pads`: the pads' sounds can be changed, so it is found by name. */
function padFor(drum: Drum, pads: string[]): number {
  const found = pads.findIndex((name) => DRUMS[drum].named.test(name));
  if (found >= 0) return found;
  // a kit with no clap claps on its snare
  return drum === 'clap' ? padFor('snare', pads) : DRUMS[drum].pad;
}

/** A one-bar drum pattern in 4/4 to start a song from: its tempo, and the sixteenths (0–15) each drum is hit on. */
export interface StarterBeat {
  name: string;
  bpm: number;
  hits: Partial<Record<Drum, number[]>>;
}

const EIGHTHS = [0, 2, 4, 6, 8, 10, 12, 14];

export const STARTER_BEATS: StarterBeat[] = [
  { name: 'Pop', bpm: 104, hits: { kick: [0, 8, 10], snare: [4, 12], hat: EIGHTHS } },
  { name: 'Hip-hop', bpm: 88, hits: { kick: [0, 7, 10], snare: [4, 12], hat: [...EIGHTHS, 15] } },
  { name: 'House', bpm: 124, hits: { kick: [0, 4, 8, 12], clap: [4, 12], openHat: [2, 6, 10, 14] } },
  { name: 'Rock', bpm: 116, hits: { kick: [0, 6, 8], snare: [4, 12], hat: EIGHTHS } },
];

/** A starter beat as one bar of drum hits on the pads named `pads` (pad 0 first), a sixteenth being `stepTicks` ticks. */
export function beatLoop(beat: StarterBeat, stepTicks: number, pads: string[]): Baked {
  const notes = (Object.keys(beat.hits) as Drum[]).flatMap((drum) =>
    beat.hits[drum]!.map(
      (step): LoopNote => ({
        tick: step * stepTicks,
        duration: 1,
        pitch: padFor(drum, pads),
        drum: true,
        velocity: drum === 'hat' || drum === 'openHat' ? SOFT : HARD,
      }),
    ),
  );
  return { bars: 1, notes: notes.sort((a, b) => a.tick - b.tick) };
}
