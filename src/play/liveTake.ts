import type { SheetNote } from './sheet.ts';
import { staffOf } from './sheet.ts';

export type TakeNote = Omit<SheetNote, 'id'>;

/** A key that came up: the note it wrote, and those before it on its staff it ended (see `release`). */
export interface Released {
  note: TakeNote;
  /** earlier notes of the take, with the length that now ends each where `note` starts */
  joined: TakeNote[];
}

/**
 * Times the keys played in Write mode and snaps each to the sheet's grid. A take is started on
 * its first key, at a bar line of the sheet. Times are in seconds on one clock of the caller's choosing.
 */
export class LiveTake {
  /** when, in seconds, the take's first bar line was; null before the first key */
  private origin: number | null = null;
  private startAt = 0;
  private bpm = 90;
  /** sixteenths in a beat of the sheet */
  private beat = 4;
  private held = new Map<number, number>();
  /** the notes the take has written, with where each key really came up, in sixteenths */
  private written: (TakeNote & { upAt: number })[] = [];
  /** when a key last went down or came up */
  private lastKey = 0;

  get running() {
    return this.origin !== null;
  }

  /** Starts the take at `time`, `intoBar` seconds after the bar line that is sixteenth `startAt` on the sheet. */
  start(time: number, take: { bpm: number; beat: number; startAt: number; intoBar: number }) {
    this.origin = time - take.intoBar;
    this.startAt = take.startAt;
    this.bpm = take.bpm;
    this.beat = take.beat;
    this.lastKey = time;
  }

  /** A key went down at `time`, in a running take. */
  press(pitch: number, time: number) {
    if (!this.running) return;
    this.held.set(pitch, time);
    this.lastKey = time;
  }

  /** Seconds at `now` since the last key came up with none still down; 0 while one is down. */
  quietFor(now: number): number {
    return this.running && !this.held.size ? now - this.lastKey : 0;
  }

  /**
   * The key came up: the note it played, on a grid of `grid` sixteenths; null for a key not
   * pressed in this take. Played legato, a note ends where the next on its staff starts: an
   * earlier note whose key came up less than half a beat before or after this one went down is
   * `joined` to it. A longer gap is a rest.
   */
  release(pitch: number, time: number, grid: number): Released | null {
    const down = this.held.get(pitch);
    if (down === undefined) return null;
    this.held.delete(pitch);
    this.lastKey = time;
    const note = this.note(pitch, down, time, grid);
    const downAt = this.sixteenths(down);
    const joined = this.written
      .filter((w) => staffOf(w.pitch) === staffOf(pitch) && w.start < note.start && Math.abs(w.upAt - downAt) < this.beat / 2)
      .map((w) => {
        w.length = note.start - w.start;
        return { pitch: w.pitch, start: w.start, length: w.length };
      });
    this.written.push({ ...note, upAt: this.sixteenths(time) });
    return { note, joined };
  }

  /** The keys still down, as notes lasting until `now`. */
  sounding(now: number, grid: number): TakeNote[] {
    return [...this.held].map(([pitch, start]) => this.note(pitch, start, now, grid));
  }

  /** Forgets the take; the next key starts another. */
  end() {
    this.origin = null;
    this.held.clear();
    this.written = [];
  }

  /** `time` in sixteenths on the sheet, unsnapped. */
  private sixteenths(time: number) {
    return this.startAt + ((time - this.origin!) * this.bpm) / 15;
  }

  private snap(time: number, grid: number) {
    return this.startAt + Math.max(0, Math.round((this.sixteenths(time) - this.startAt) / grid) * grid);
  }

  private note(pitch: number, from: number, to: number, grid: number): TakeNote {
    const start = this.snap(from, grid);
    return { pitch, start, length: Math.max(grid, this.snap(to, grid) - start) };
  }
}
