import type { Voice } from '../player/handColors.ts';
import type { Note } from '../shared/types.ts';

const MIDDLE_C = 60;

/** Who plays a note: the keys, a loop, or the sheet. */
export type Player = 'live' | 'loop' | 'sheet';

interface Played {
  p: number;
  v: number;
  voice: Voice;
  start: number;
  /** null while it sounds */
  end: number | null;
}

/** Shortest bar drawn, in seconds, so a key down for less than a frame still shows. */
const MIN_LENGTH = 0.01;

export interface LiveFrame {
  /** sorted by start, as the renderer wants */
  notes: Note[];
  /** who plays each of `notes` */
  voices: Voice[];
}

/**
 * The notes played live and by loops, kept for `keep` seconds after they end.
 * `frame` hands them to the falling-notes renderer with time mirrored about
 * `now`, so a sounding note grows up from its key and a finished one floats
 * away. A live note is the left hand below middle C, the right hand from it.
 * Times are in seconds on one clock of the caller's choosing.
 */
export class LiveNotes {
  private played: Played[] = [];

  constructor(private readonly keep: number) {}

  private voiceOf(pitch: number, by: Player): Voice {
    if (by !== 'live') return by;
    return pitch < MIDDLE_C ? 'L' : 'R';
  }

  press(pitch: number, velocity: number, time: number, by: Player = 'live') {
    // a key struck again without a note-off ends its earlier note
    this.release(pitch, time, by);
    this.played.push({ p: pitch, v: velocity, voice: this.voiceOf(pitch, by), start: time, end: null });
  }

  /** Ends the note at `pitch` that `by` plays. */
  release(pitch: number, time: number, by: Player = 'live') {
    const voice = this.voiceOf(pitch, by);
    for (const note of this.played) if (note.p === pitch && note.voice === voice && note.end === null) note.end = time;
  }

  /** Pitches whose key is down, low to high; loop and sheet notes are not keys. */
  held(): number[] {
    return this.played
      .filter((note) => note.end === null && (note.voice === 'L' || note.voice === 'R'))
      .map((note) => note.p)
      .sort((a, b) => a - b);
  }

  /**
   * The notes to draw at `now`. One still sounding starts at `now`; one that
   * ended `x` seconds ago starts `x` seconds ahead, so it sits `x` seconds
   * above the keyboard.
   */
  frame(now: number): LiveFrame {
    this.played = this.played.filter((note) => note.end === null || note.end > now - this.keep);
    const drawn = this.played
      .map((note) => {
        const end = note.end ?? now;
        const shown: Note = { t: 2 * now - end, d: Math.max(MIN_LENGTH, end - note.start), p: note.p, v: note.v };
        return { shown, voice: note.voice };
      })
      .sort((a, b) => a.shown.t - b.shown.t);
    return { notes: drawn.map((d) => d.shown), voices: drawn.map((d) => d.voice) };
  }
}
