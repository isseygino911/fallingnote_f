import type { Sheet } from './sheet.ts';
import { noteEnd, sheetEnd } from './sheet.ts';

/** How often the player queues notes, and how far ahead, in ms and seconds. */
const TICK_MS = 25;
const AHEAD = 0.1;
/** Seconds from Play to the first note, so it is queued in time. */
const LEAD = 0.05;

/** Sounds and shows one note `seconds` long at audio-clock `time`. */
export type PlaySheetNote = (pitch: number, seconds: number, time: number) => void;

/**
 * Plays the sheet from `from`, a sixteenth, queuing notes a little ahead on the audio clock so
 * edits made while it plays are heard. Pause keeps the place; the end goes back to the start.
 */
export class SheetPlayer {
  playing = false;
  /** the sixteenth playback starts or resumes from */
  from = 0;
  private startedAt = 0;
  private queuedTo = 0;
  private timer: ReturnType<typeof setInterval> | undefined;

  constructor(
    private readonly sheet: () => Sheet,
    /** the audio clock, in seconds */
    private readonly clock: () => number,
    private readonly playNote: PlaySheetNote,
    /** stops every note sounding */
    private readonly silence: () => void,
    private readonly onChange: () => void,
  ) {}

  /** Seconds per sixteenth. */
  private get step() {
    return 15 / this.sheet().bpm;
  }

  /** The sixteenth being heard: where it plays now, or where it would resume. */
  position(): number {
    if (!this.playing) return this.from;
    return this.from + Math.max(0, this.clock() - this.startedAt) / this.step;
  }

  play() {
    if (this.playing) return;
    const end = sheetEnd(this.sheet());
    if (!end) return;
    if (this.from >= end) this.from = 0;
    this.playing = true;
    this.startedAt = this.clock() + LEAD;
    this.queuedTo = this.from;
    // a note already sounding where play resumes is heard for what is left of it
    for (const note of this.sheet().notes) {
      if (note.start < this.from && noteEnd(note) > this.from) {
        this.playNote(note.pitch, (noteEnd(note) - this.from) * this.step, this.startedAt);
      }
    }
    this.tick();
    this.timer = setInterval(this.tick, TICK_MS);
    this.onChange();
  }

  private tick = () => {
    const horizon = this.from + (this.clock() + AHEAD - this.startedAt) / this.step;
    for (const note of this.sheet().notes) {
      if (note.start >= this.queuedTo && note.start < horizon) {
        this.playNote(note.pitch, note.length * this.step, this.startedAt + (note.start - this.from) * this.step);
      }
    }
    this.queuedTo = Math.max(this.queuedTo, horizon);
    if (this.position() >= sheetEnd(this.sheet())) this.stop(0);
  };

  private stop(at: number) {
    clearInterval(this.timer);
    this.playing = false;
    this.from = at;
    this.silence();
    this.onChange();
  }

  pause() {
    if (this.playing) this.stop(Math.floor(this.position()));
  }

  /** Moves the place to sixteenth `at`; playing goes on from there. */
  seek(at: number) {
    const playing = this.playing;
    if (playing) this.stop(at);
    else this.from = at;
    if (playing) this.play();
    else this.onChange();
  }

  /** Sounds `pitch` once for `length` sixteenths, as a note put on the sheet is heard. */
  audition(pitch: number, length: number) {
    this.playNote(pitch, length * this.step, this.clock());
  }

  dispose() {
    clearInterval(this.timer);
  }
}
