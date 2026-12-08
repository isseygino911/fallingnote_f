import { beforeEach, describe, expect, it } from 'vitest';
import { LiveTake } from './liveTake.ts';

/** At 60 bpm a sixteenth is 0.25 s. The take's first bar line is sixteenth 16 and was at 9.5 s. */
const START = { bpm: 60, beat: 4, startAt: 16, intoBar: 0.5 };

describe('LiveTake', () => {
  let take: LiveTake;

  beforeEach(() => {
    take = new LiveTake();
    take.start(10, START);
  });

  it('is running once started and not after it ends', () => {
    expect(new LiveTake().running).toBe(false);
    expect(take.running).toBe(true);
    take.end();
    expect(take.running).toBe(false);
  });

  it('returns the note a key played, snapped to the grid and placed after startAt', () => {
    take.press(60, 10);
    expect(take.release(60, 11, 1)?.note).toEqual({ pitch: 60, start: 18, length: 4 });
  });

  it('snaps to the nearest multiple of the grid', () => {
    take.press(60, 10.5);
    // 1 s in = sixteenth 4, 2 s in = sixteenth 8; a grid of 4 keeps both
    expect(take.release(60, 11.5, 4)?.note).toEqual({ pitch: 60, start: 20, length: 4 });
  });

  it('never starts a note before startAt', () => {
    take.press(60, 9);
    expect(take.release(60, 9.4, 1)?.note).toEqual({ pitch: 60, start: 16, length: 1 });
  });

  it('gives a note at least one grid of length', () => {
    take.press(60, 10);
    expect(take.release(60, 10, 4)?.note).toEqual({ pitch: 60, start: 20, length: 4 });
  });

  it('returns null for a key that was not pressed', () => {
    expect(take.release(60, 11, 1)).toBeNull();
  });

  it('returns null the second time a key is released', () => {
    take.press(60, 10);
    take.release(60, 11, 1);
    expect(take.release(60, 12, 1)).toBeNull();
  });

  it('records no key before the take has started', () => {
    const idle = new LiveTake();
    idle.press(60, 10);
    expect(idle.release(60, 11, 1)).toBeNull();
    expect(idle.sounding(11, 1)).toEqual([]);
  });

  it('lists the keys still down as notes lasting to now', () => {
    take.press(60, 10);
    take.press(64, 10.25);
    take.press(67, 10.5);
    take.release(67, 10.75, 1);
    expect(take.sounding(11, 1)).toEqual([
      { pitch: 60, start: 18, length: 4 },
      { pitch: 64, start: 19, length: 3 },
    ]);
  });

  it('forgets held keys when the take ends', () => {
    take.press(60, 10);
    take.end();
    expect(take.sounding(11, 1)).toEqual([]);
    take.start(20, START);
    expect(take.release(60, 21, 1)).toBeNull();
  });

  it('times a new take from its own start', () => {
    take.end();
    take.start(20, { bpm: 120, beat: 4, startAt: 0, intoBar: 0 });
    take.press(60, 20.5);
    // at 120 bpm a sixteenth is 0.125 s
    expect(take.release(60, 21, 1)?.note).toEqual({ pitch: 60, start: 4, length: 4 });
  });

  describe('quietFor', () => {
    it('is 0 when the take is not running', () => {
      expect(new LiveTake().quietFor(20)).toBe(0);
    });

    it('counts from the start of the take before any key', () => {
      expect(take.quietFor(12)).toBe(2);
    });

    it('is 0 while a key is down', () => {
      take.press(60, 11);
      expect(take.quietFor(13)).toBe(0);
    });

    it('counts from the last key coming up once none is down', () => {
      take.press(60, 11);
      take.release(60, 12, 1);
      expect(take.quietFor(13.5)).toBe(1.5);
    });

    it('stays 0 until every held key is up', () => {
      take.press(60, 11);
      take.press(64, 11.5);
      take.release(60, 12, 1);
      expect(take.quietFor(13)).toBe(0);
      take.release(64, 12.5, 1);
      expect(take.quietFor(13)).toBe(0.5);
    });

    it('is 0 after the take ends', () => {
      take.end();
      expect(take.quietFor(20)).toBe(0);
    });

    it('counts from the new start once a take starts again', () => {
      take.press(60, 11);
      take.end();
      take.start(30, START);
      expect(take.quietFor(31)).toBe(1);
    });
  });

  describe('legato joining', () => {
    /** Sixteenth n is at n / 4 s; the take's bar line is at 0 s. */
    const FROM_ZERO = { bpm: 60, beat: 4, startAt: 0, intoBar: 0 };

    beforeEach(() => {
      take.end();
      take.start(0, FROM_ZERO);
    });

    /** Presses `pitch` at `down` and releases it at `up`, on a grid of 1. */
    const tap = (pitch: number, down: number, up: number) => {
      take.press(pitch, down);
      return take.release(pitch, up, 1);
    };

    it('joins an earlier note whose key came up a little before the next went down', () => {
      tap(60, 0, 0.85);
      expect(tap(62, 1.0, 1.9)).toEqual({
        note: { pitch: 62, start: 4, length: 4 },
        joined: [{ pitch: 60, start: 0, length: 4 }],
      });
    });

    it('joins an earlier note whose key came up after the next went down', () => {
      take.press(60, 0);
      take.press(62, 1.0);
      expect(take.release(60, 1.1, 1)).toEqual({ note: { pitch: 60, start: 0, length: 4 }, joined: [] });
      expect(take.release(62, 2, 1)).toEqual({
        note: { pitch: 62, start: 4, length: 4 },
        joined: [{ pitch: 60, start: 0, length: 4 }],
      });
    });

    it('keeps a rest of a full beat', () => {
      tap(60, 0, 1.0);
      expect(tap(62, 2.0, 3)?.joined).toEqual([]);
    });

    it('does not join a note on the other staff', () => {
      tap(48, 0, 0.9);
      expect(tap(62, 1.0, 2)?.joined).toEqual([]);
    });

    it('forgets the notes written before the take ended', () => {
      tap(60, 0, 0.9);
      take.end();
      take.start(10, FROM_ZERO);
      expect(tap(62, 11, 12)?.joined).toEqual([]);
    });
  });
});
