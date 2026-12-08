import type { SheetNote } from './sheet.ts';
import { staffOf } from './sheet.ts';

export type TakeNote = Omit<SheetNote, 'id'>;

/** A key that came up: the note it wrote, and the earlier notes of the take it changed (see `release`). */
export interface Released {
  note: TakeNote;
  /** earlier notes of the take, each with the length it is now written with */
  joined: TakeNote[];
}

/** A note of a take as played: its length snapped to the grid, and where its key really came up. */
export interface Played extends TakeNote {
  upAt: number;
}

/**
 * The lengths the notes of a take are written with, as a printed part writes what is played, in
 * the order of `notes`. On each staff, notes struck together end together at the staff's next note,
 * but for one held a beat or more past it, which keeps its own length; a gap shorter than a beat is
 * no rest. A note is tied over a bar line only when it is struck in the beat before it and its key
 * comes up after it; any other note stops at the bar line. The staff's last notes keep their lengths.
 * Bar lines are `bar` sixteenths apart from 0; a beat is `beat` sixteenths.
 */
export function engraved(notes: Played[], beat: number, bar: number): number[] {
  const ends = notes.map((n) => n.start + n.length);
  const barLine = (start: number) => (Math.floor(start / bar) + 1) * bar;
  for (const staff of [1, 2]) {
    const onStaff = notes.map((_, i) => i).filter((i) => staffOf(notes[i].pitch) === staff);
    const onsets = [...new Set(onStaff.map((i) => notes[i].start))].sort((a, b) => a - b);
    onsets.slice(0, -1).forEach((start, k) => {
      const following = onsets[k + 1];
      const chord = onStaff.filter((i) => notes[i].start === start && ends[i] < following + beat);
      if (!chord.length) return;
      const last = Math.max(...chord.map((i) => ends[i]));
      let end = following - last >= beat ? last : following;
      // a note that reaches the next only by being written so stops at the bar line between them
      if (end > barLine(start) && Math.max(...chord.map((i) => notes[i].upAt)) < barLine(start) + beat / 4) end = barLine(start);
      for (const i of chord) ends[i] = end;
    });
  }
  return notes.map((n, i) => (ends[i] > barLine(n.start) && barLine(n.start) - n.start > beat ? barLine(n.start) : ends[i]) - n.start);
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
  /** sixteenths in a beat, and in a bar, of the sheet */
  private beat = 4;
  private bar = 16;
  private held = new Map<number, number>();
  /** the notes the take has played, in sixteenths */
  private played: Played[] = [];
  /** the length each of them is written with now */
  private lengths: number[] = [];
  /** when a key last went down or came up */
  private lastKey = 0;

  get running() {
    return this.origin !== null;
  }

  /** Starts the take at `time`, `intoBar` seconds after the bar line that is sixteenth `startAt` on the sheet. */
  start(time: number, take: { bpm: number; beat: number; bar: number; startAt: number; intoBar: number }) {
    this.origin = time - take.intoBar;
    this.startAt = take.startAt;
    this.bpm = take.bpm;
    this.beat = take.beat;
    this.bar = take.bar;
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
   * The key came up: the note it played, on a grid of `grid` sixteenths, written as `engraved`
   * has it; null for a key not pressed in this take. Each earlier note of the take whose written
   * length that changes is `joined`.
   */
  release(pitch: number, time: number, grid: number): Released | null {
    const down = this.held.get(pitch);
    if (down === undefined) return null;
    this.held.delete(pitch);
    this.lastKey = time;
    this.played.push({ ...this.note(pitch, down, time, grid), upAt: this.sixteenths(time) });
    const before = this.lengths;
    this.lengths = engraved(this.played, this.beat, this.bar);
    const written = this.played.map(({ pitch, start }, i) => ({ pitch, start, length: this.lengths[i] }));
    return { note: written.at(-1)!, joined: written.slice(0, -1).filter((note, i) => note.length !== before[i]) };
  }

  /** The keys still down, as notes lasting until `now`. */
  sounding(now: number, grid: number): TakeNote[] {
    return [...this.held].map(([pitch, start]) => this.note(pitch, start, now, grid));
  }

  /** Forgets the take; the next key starts another. */
  end() {
    this.origin = null;
    this.held.clear();
    this.played = [];
    this.lengths = [];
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
