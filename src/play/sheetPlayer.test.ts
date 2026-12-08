import type { Mock } from 'vitest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Sheet } from './sheet.ts';
import { EMPTY_SHEET } from './sheet.ts';
import type { PlaySheetNote } from './sheetPlayer.ts';
import { SheetPlayer } from './sheetPlayer.ts';

/** At 60 bpm a sixteenth is 0.25 s. The sheet ends at sixteenth 12, 3 s after it starts. */
const SHEET: Sheet = {
  ...EMPTY_SHEET,
  bpm: 60,
  notes: [
    { id: 'n1', pitch: 60, start: 0, length: 4 },
    { id: 'n2', pitch: 64, start: 2, length: 4 },
    { id: 'n3', pitch: 67, start: 8, length: 4 },
  ],
};

const START_CLOCK = 10;
/** the audio time of sixteenth 0 after play() at START_CLOCK */
const STARTED_AT = START_CLOCK + 0.05;

describe('SheetPlayer', () => {
  let sheet: Sheet;
  let now: number;
  let playNote: Mock<PlaySheetNote>;
  let silence: Mock<() => void>;
  let onChange: Mock<() => void>;
  let player: SheetPlayer;

  /** Moves the audio clock to `time` and lets the player's timer fire once. */
  const advanceTo = (time: number) => {
    now = time;
    vi.advanceTimersByTime(25);
  };

  beforeEach(() => {
    vi.useFakeTimers();
    sheet = SHEET;
    now = START_CLOCK;
    playNote = vi.fn<PlaySheetNote>();
    silence = vi.fn<() => void>();
    onChange = vi.fn<() => void>();
    player = new SheetPlayer(() => sheet, () => now, playNote, silence, onChange);
  });

  afterEach(() => {
    player.dispose();
    vi.useRealTimers();
  });

  describe('play', () => {
    it('does nothing on an empty sheet', () => {
      sheet = EMPTY_SHEET;
      player.play();
      expect(player.playing).toBe(false);
      expect(playNote).not.toHaveBeenCalled();
      expect(onChange).not.toHaveBeenCalled();
    });

    it('queues the notes within the lookahead, with audio times and lengths in seconds', () => {
      player.play();
      expect(player.playing).toBe(true);
      expect(playNote.mock.calls).toEqual([[60, 1, STARTED_AT]]);
    });

    it('queues later notes as the clock advances, each exactly once', () => {
      player.play();
      advanceTo(10.5);
      expect(playNote.mock.calls).toEqual([
        [60, 1, STARTED_AT],
        [64, 1, STARTED_AT + 0.5],
      ]);
      advanceTo(10.5);
      advanceTo(10.6);
      expect(playNote).toHaveBeenCalledTimes(2);
      advanceTo(12);
      expect(playNote).toHaveBeenCalledTimes(3);
      expect(playNote).toHaveBeenLastCalledWith(67, 1, STARTED_AT + 2);
    });

    it('plays a note added while it plays', () => {
      player.play();
      sheet = { ...sheet, notes: [...sheet.notes, { id: 'n4', pitch: 72, start: 6, length: 2 }] };
      advanceTo(11.5);
      expect(playNote).toHaveBeenCalledWith(72, 0.5, STARTED_AT + 1.5);
    });

    it('advances its position with the clock', () => {
      player.play();
      expect(player.position()).toBe(0);
      now = 10.55;
      expect(player.position()).toBeCloseTo(2);
    });

    it('is notified of the change', () => {
      player.play();
      expect(onChange).toHaveBeenCalledTimes(1);
    });

    it('does not start a second time while playing', () => {
      player.play();
      player.play();
      expect(onChange).toHaveBeenCalledTimes(1);
      expect(playNote).toHaveBeenCalledTimes(1);
    });

    it('stops at the end of the sheet and goes back to the start', () => {
      player.play();
      advanceTo(13.1);
      expect(player.playing).toBe(false);
      expect(player.from).toBe(0);
      expect(player.position()).toBe(0);
      expect(silence).toHaveBeenCalledTimes(1);
      expect(onChange).toHaveBeenCalledTimes(2);
    });

    it('starts from the beginning when the place is at or past the end', () => {
      player.seek(20);
      player.play();
      expect(player.playing).toBe(true);
      expect(player.from).toBe(0);
      expect(playNote.mock.calls).toEqual([[60, 1, STARTED_AT]]);
    });
  });

  describe('pause', () => {
    it('keeps the whole sixteenth it reached, silences and stops', () => {
      player.play();
      advanceTo(10.675);
      player.pause();
      expect(player.playing).toBe(false);
      expect(player.from).toBe(2);
      expect(player.position()).toBe(2);
      expect(silence).toHaveBeenCalledTimes(1);
      expect(onChange).toHaveBeenCalledTimes(2);
    });

    it('does nothing when not playing', () => {
      player.pause();
      expect(silence).not.toHaveBeenCalled();
      expect(onChange).not.toHaveBeenCalled();
    });

    it('queues nothing more after it', () => {
      player.play();
      player.pause();
      playNote.mockClear();
      advanceTo(12);
      expect(playNote).not.toHaveBeenCalled();
    });

    it('lets play resume from the kept place, finishing a note already sounding', () => {
      player.play();
      advanceTo(10.675);
      player.pause();
      playNote.mockClear();
      now = 20;
      player.play();
      // the first note began at 0 and ends at 4: 2 sixteenths are left; the second begins right at 2
      expect(playNote.mock.calls).toEqual([
        [60, 0.5, 20.05],
        [64, 1, 20.05],
      ]);
    });
  });

  describe('seek', () => {
    it('sets the place while paused, without playing', () => {
      player.seek(8);
      expect(player.from).toBe(8);
      expect(player.position()).toBe(8);
      expect(player.playing).toBe(false);
      expect(playNote).not.toHaveBeenCalled();
      expect(onChange).toHaveBeenCalledTimes(1);
    });

    it('plays from the new place after a paused seek', () => {
      player.seek(8);
      player.play();
      expect(playNote.mock.calls).toEqual([[67, 1, STARTED_AT]]);
    });

    it('restarts from there while playing', () => {
      player.play();
      playNote.mockClear();
      player.seek(8);
      expect(player.playing).toBe(true);
      expect(player.from).toBe(8);
      expect(silence).toHaveBeenCalledTimes(1);
      expect(playNote.mock.calls).toEqual([[67, 1, STARTED_AT]]);
    });
  });

  describe('audition', () => {
    it('sounds the pitch once, for its length in seconds, at the audio clock now', () => {
      player.audition(72, 6);
      expect(playNote.mock.calls).toEqual([[72, 1.5, START_CLOCK]]);
    });

    it('leaves a paused player paused, at its place, and tells no one', () => {
      player.seek(8);
      onChange.mockClear();
      player.audition(72, 4);
      expect(player.playing).toBe(false);
      expect(player.from).toBe(8);
      expect(onChange).not.toHaveBeenCalled();
    });

    it('does not interrupt playback', () => {
      player.play();
      playNote.mockClear();
      onChange.mockClear();
      player.audition(72, 4);
      expect(player.playing).toBe(true);
      expect(player.from).toBe(0);
      expect(silence).not.toHaveBeenCalled();
      expect(onChange).not.toHaveBeenCalled();
      expect(playNote.mock.calls).toEqual([[72, 1, START_CLOCK]]);
    });
  });
});
