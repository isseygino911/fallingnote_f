import type { Note, Pedal } from '../shared/types.ts';
import { FIRST_PITCH, LAST_PITCH } from '../player/keyboard.ts';

/** Longest a pedalled note is left to ring, in seconds. */
const MAX_SUSTAIN = 12;

/** The pedal press that is down at `time`, if any (pedals sorted by start). */
function pedalAt(pedals: Pedal[], time: number): Pedal | undefined {
  let lo = 0;
  let hi = pedals.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (pedals[mid].t <= time) lo = mid + 1;
    else hi = mid;
  }
  const pedal = pedals[lo - 1];
  return pedal && time < pedal.t + pedal.d ? pedal : undefined;
}

/**
 * How long each note sounds, in the order of `notes` (sorted by start). A key
 * released while the sustain pedal is down keeps sounding until the pedal
 * comes up or the same pitch is struck again, for at most MAX_SUSTAIN seconds.
 */
export function soundingDurations(notes: Note[], pedals: Pedal[]): number[] {
  const durations = new Array<number>(notes.length);
  /** start of the next note on each pitch, walking backwards */
  const nextStrike = new Array<number>(LAST_PITCH - FIRST_PITCH + 1).fill(Infinity);
  for (let i = notes.length - 1; i >= 0; i--) {
    const note = notes[i];
    const release = note.t + note.d;
    const restrike = nextStrike[note.p - FIRST_PITCH];
    nextStrike[note.p - FIRST_PITCH] = note.t;
    const pedal = pedalAt(pedals, release);
    // a strike that lands before the key is up does not shorten the note
    const end = pedal && restrike >= release ? Math.min(pedal.t + pedal.d, restrike) : release;
    durations[i] = Math.max(note.d, Math.min(end - note.t, MAX_SUSTAIN));
  }
  return durations;
}
