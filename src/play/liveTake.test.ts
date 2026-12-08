import { beforeEach, describe, expect, it } from 'vitest';
import { engraved, LiveTake, type Played } from './liveTake.ts';

/** At 60 bpm a sixteenth is 0.25 s. The take's first bar line is sixteenth 16 and was at 9.5 s. */
const START = { bpm: 60, beat: 4, bar: 16, startAt: 16, intoBar: 0.5 };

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
    take.start(20, { bpm: 120, beat: 4, bar: 16, startAt: 0, intoBar: 0 });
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

  describe('written lengths', () => {
    /** Sixteenth n is at n / 4 s; the take's bar line is at 0 s. */
    const FROM_ZERO = { bpm: 60, beat: 4, bar: 16, startAt: 0, intoBar: 0 };

    beforeEach(() => {
      take.end();
      take.start(0, FROM_ZERO);
    });

    /** Presses `pitch` at `down` and releases it at `up`, on a grid of 1. */
    const tap = (pitch: number, down: number, up: number) => {
      take.press(pitch, down);
      return take.release(pitch, up, 1);
    };

    it('ends notes struck together at the next note of the staff and joins them', () => {
      take.press(60, 0);
      take.press(64, 0);
      expect(take.release(60, 0.25, 1)).toEqual({ note: { pitch: 60, start: 0, length: 1 }, joined: [] });
      expect(take.release(64, 0.5, 1)).toEqual({ note: { pitch: 64, start: 0, length: 2 }, joined: [] });
      expect(tap(62, 1, 2)).toEqual({
        note: { pitch: 62, start: 4, length: 4 },
        joined: [
          { pitch: 60, start: 0, length: 4 },
          { pitch: 64, start: 0, length: 4 },
        ],
      });
    });

    it('keeps the length of a chord note held a beat or more past the next note', () => {
      take.press(60, 0);
      take.press(64, 0);
      take.press(62, 1);
      take.release(60, 1.5, 1);
      expect(take.release(62, 2, 1)).toEqual({
        note: { pitch: 62, start: 4, length: 4 },
        joined: [{ pitch: 60, start: 0, length: 4 }],
      });
      expect(take.release(64, 3.5, 1)).toEqual({ note: { pitch: 64, start: 0, length: 14 }, joined: [] });
    });

    it('fills a gap of less than a beat before the next note', () => {
      tap(60, 0, 0.5);
      expect(tap(62, 1.25, 2.25)).toEqual({
        note: { pitch: 62, start: 5, length: 4 },
        joined: [{ pitch: 60, start: 0, length: 5 }],
      });
    });

    it('keeps a rest of a full beat', () => {
      tap(60, 0, 0.5);
      expect(tap(62, 1.5, 2.5)?.joined).toEqual([]);
    });

    it('stops a note struck more than a beat before a bar line at it, though its key stays down past it', () => {
      expect(tap(60, 1, 5)?.note).toEqual({ pitch: 60, start: 4, length: 12 });
      expect(tap(62, 5, 6)?.joined).toEqual([]);
    });

    it('keeps the length past the bar line of a note struck in the last beat and released after it', () => {
      expect(tap(60, 3, 5)?.note).toEqual({ pitch: 60, start: 12, length: 8 });
      expect(tap(62, 5, 6)?.joined).toEqual([]);
    });

    it('stops a note of the last beat at the bar line when its key came up just after it and the next note is past it', () => {
      expect(tap(60, 3, 3.75)?.note).toEqual({ pitch: 60, start: 12, length: 3 });
      expect(tap(62, 4.5, 5.5)).toEqual({
        note: { pitch: 62, start: 18, length: 4 },
        joined: [{ pitch: 60, start: 12, length: 4 }],
      });
    });

    it('reaches the next note past the bar line when its key came up a quarter of a beat or more after it', () => {
      tap(60, 3, 4.25);
      expect(tap(62, 4.5, 5.5)?.joined).toEqual([{ pitch: 60, start: 12, length: 6 }]);
    });

    it('does not join a note on the other staff', () => {
      tap(48, 0, 0.25);
      expect(tap(62, 1, 2)?.joined).toEqual([]);
    });

    it('keeps the lengths of the staff’s last notes', () => {
      expect(tap(60, 0, 0.5)).toEqual({ note: { pitch: 60, start: 0, length: 2 }, joined: [] });
    });

    it('joins only the notes whose written length changed', () => {
      take.press(60, 0);
      take.press(62, 1);
      expect(take.release(60, 1.1, 1)).toEqual({ note: { pitch: 60, start: 0, length: 4 }, joined: [] });
      expect(take.release(62, 2, 1)).toEqual({ note: { pitch: 62, start: 4, length: 4 }, joined: [] });
    });

    it('forgets the notes written before the take ended', () => {
      tap(60, 0, 0.5);
      take.end();
      take.start(10, FROM_ZERO);
      expect(tap(62, 11, 12)?.joined).toEqual([]);
    });
  });
});

describe('engraved', () => {
  const BEAT = 4;
  const BAR = 16;

  /** A note of a take, its key coming up where it ends unless `upAt` says otherwise. */
  const played = (pitch: number, start: number, length: number, upAt = start + length): Played => ({
    pitch,
    start,
    length,
    upAt,
  });

  it('ends notes struck together at the next onset of the staff', () => {
    const notes = [played(60, 0, 1), played(64, 0, 2), played(67, 0, 3), played(62, 4, 4)];
    expect(engraved(notes, BEAT, BAR)).toEqual([4, 4, 4, 4]);
  });

  it('keeps the length of a chord note held a beat or more past the next onset', () => {
    const notes = [played(60, 0, 6), played(64, 0, 12), played(62, 4, 4)];
    expect(engraved(notes, BEAT, BAR)).toEqual([4, 12, 4]);
  });

  it('fills a gap shorter than a beat', () => {
    expect(engraved([played(60, 0, 2), played(62, 5, 2)], BEAT, BAR)).toEqual([5, 2]);
  });

  it('leaves a rest for a gap of a beat or more', () => {
    expect(engraved([played(60, 0, 2), played(62, 6, 2)], BEAT, BAR)).toEqual([2, 2]);
  });

  it('stops a note struck more than a beat before a bar line at it, though held past it', () => {
    expect(engraved([played(60, 4, 16), played(62, 20, 4)], BEAT, BAR)).toEqual([12, 4]);
  });

  it('keeps the length past the bar line of a note struck in the last beat and released after it', () => {
    expect(engraved([played(60, 12, 8), played(62, 20, 4)], BEAT, BAR)).toEqual([8, 4]);
  });

  it('stops a note of the last beat at the bar line when released before a quarter of a beat after it', () => {
    // it would only reach the next onset, at 18, past the bar line
    expect(engraved([played(60, 12, 3, 16.5), played(62, 18, 4)], BEAT, BAR)).toEqual([4, 4]);
  });

  it('lets a note of the last beat reach the next onset past the bar line when released a quarter of a beat after it', () => {
    expect(engraved([played(60, 12, 3, 17), played(62, 18, 4)], BEAT, BAR)).toEqual([6, 4]);
  });

  it('writes each staff on its own', () => {
    // 62 is on the other staff than 48, so it is not the next note of 48
    expect(engraved([played(48, 0, 1), played(62, 4, 4)], BEAT, BAR)).toEqual([1, 4]);
  });

  it('keeps the lengths of the last onset of a staff', () => {
    const notes = [played(60, 0, 2), played(64, 4, 1), played(67, 4, 3)];
    expect(engraved(notes, BEAT, BAR)).toEqual([4, 1, 3]);
  });

  it('returns the lengths in the order of the notes', () => {
    const notes = [played(62, 4, 4), played(60, 0, 2)];
    expect(engraved(notes, BEAT, BAR)).toEqual([4, 4]);
  });
});
