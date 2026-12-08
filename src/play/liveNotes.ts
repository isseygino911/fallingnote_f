import type { Note } from '../shared/types.ts';

interface Played {
  p: number;
  v: number;
  start: number;
  /** null while the key is down */
  end: number | null;
}

/** Shortest bar drawn, in seconds, so a key down for less than a frame still shows. */
const MIN_LENGTH = 0.01;

/**
 * The notes played live, kept for `keep` seconds after their key comes up.
 * `frame` hands them to the falling-notes renderer with time mirrored about
 * `now`, so a held note grows up from its key and a finished one floats away.
 * Times are in seconds on one clock of the caller's choosing.
 */
export class LiveNotes {
  private played: Played[] = [];

  constructor(private readonly keep: number) {}

  press(pitch: number, velocity: number, time: number) {
    // a key struck again without a note-off ends its earlier note
    this.release(pitch, time);
    this.played.push({ p: pitch, v: velocity, start: time, end: null });
  }

  release(pitch: number, time: number) {
    for (const note of this.played) if (note.p === pitch && note.end === null) note.end = time;
  }

  /** Pitches whose key is down, low to high. */
  held(): number[] {
    return this.played
      .filter((note) => note.end === null)
      .map((note) => note.p)
      .sort((a, b) => a - b);
  }

  /**
   * The notes to draw at `now`, sorted by start as the renderer wants. A note
   * still held starts at `now` (it is sounding); one released `x` seconds ago
   * starts `x` seconds ahead, so it sits `x` seconds above the keyboard.
   */
  frame(now: number): Note[] {
    this.played = this.played.filter((note) => note.end === null || note.end > now - this.keep);
    return this.played
      .map((note) => {
        const end = note.end ?? now;
        return { t: 2 * now - end, d: Math.max(MIN_LENGTH, end - note.start), p: note.p, v: note.v };
      })
      .sort((a, b) => a.t - b.t);
  }
}
