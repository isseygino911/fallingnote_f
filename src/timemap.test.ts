// Contract from docs/plans/sheet-music.md: anchors are `[quarter, seconds][]`, strictly increasing in
// both columns and never empty. `./timemap.ts` exports secondsToQuarter, quarterToSeconds and
// entryIndexAt. An empty `qstamps` list has no value at or before any position, so entryIndexAt is -1.
// `holds` is what makes a click on a note show that note: see Score.tsx.
import { describe, expect, it } from 'vitest';
import type { Hold } from './timemap.ts';
import { entryIndexAt, holds, quarterToSeconds, secondsToQuarter } from './timemap.ts';

/** Uneven on purpose: 2 s per 4 quarters, then 4 s per 4 quarters, then 1 s per 2 quarters. */
const anchors: [number, number][] = [
  [0, 1],
  [4, 3],
  [8, 7],
  [10, 8],
];
const single: [number, number][] = [[2, 5]];

describe('secondsToQuarter', () => {
  it('returns the quarter of an anchor hit exactly', () => {
    for (const [quarter, seconds] of anchors) {
      expect(secondsToQuarter(anchors, seconds)).toBeCloseTo(quarter, 10);
    }
  });

  it('interpolates linearly between the two surrounding anchors', () => {
    expect(secondsToQuarter(anchors, 2)).toBeCloseTo(2, 10);
    expect(secondsToQuarter(anchors, 1.5)).toBeCloseTo(1, 10);
    expect(secondsToQuarter(anchors, 4)).toBeCloseTo(5, 10);
    expect(secondsToQuarter(anchors, 6)).toBeCloseTo(7, 10);
    expect(secondsToQuarter(anchors, 7.25)).toBeCloseTo(8.5, 10);
  });

  it('clamps to the first anchor before it and to the last anchor after it', () => {
    expect(secondsToQuarter(anchors, 0)).toBe(0);
    expect(secondsToQuarter(anchors, -5)).toBe(0);
    expect(secondsToQuarter(anchors, 8.01)).toBe(10);
    expect(secondsToQuarter(anchors, 1000)).toBe(10);
  });

  it('returns the only quarter of a single-anchor list for any time', () => {
    expect(secondsToQuarter(single, 0)).toBe(2);
    expect(secondsToQuarter(single, 5)).toBe(2);
    expect(secondsToQuarter(single, 99)).toBe(2);
  });
});

describe('quarterToSeconds', () => {
  it('returns the seconds of an anchor hit exactly', () => {
    for (const [quarter, seconds] of anchors) {
      expect(quarterToSeconds(anchors, quarter)).toBeCloseTo(seconds, 10);
    }
  });

  it('interpolates linearly between the two surrounding anchors', () => {
    expect(quarterToSeconds(anchors, 2)).toBeCloseTo(2, 10);
    expect(quarterToSeconds(anchors, 1)).toBeCloseTo(1.5, 10);
    expect(quarterToSeconds(anchors, 5)).toBeCloseTo(4, 10);
    expect(quarterToSeconds(anchors, 7)).toBeCloseTo(6, 10);
    expect(quarterToSeconds(anchors, 8.5)).toBeCloseTo(7.25, 10);
  });

  it('clamps to the first anchor before it and to the last anchor after it', () => {
    expect(quarterToSeconds(anchors, -1)).toBe(1);
    expect(quarterToSeconds(anchors, 10.5)).toBe(8);
    expect(quarterToSeconds(anchors, 1000)).toBe(8);
  });

  it('returns the only seconds of a single-anchor list for any quarter', () => {
    expect(quarterToSeconds(single, 0)).toBe(5);
    expect(quarterToSeconds(single, 2)).toBe(5);
    expect(quarterToSeconds(single, 99)).toBe(5);
  });
});

describe('secondsToQuarter and quarterToSeconds', () => {
  it('undo each other inside the anchored range', () => {
    for (let seconds = 1; seconds <= 8; seconds += 0.25) {
      expect(quarterToSeconds(anchors, secondsToQuarter(anchors, seconds))).toBeCloseTo(seconds, 10);
    }
  });

  it('do not mutate the anchors', () => {
    const copy = anchors.map((anchor) => [...anchor]);
    secondsToQuarter(anchors, 4);
    quarterToSeconds(anchors, 5);
    expect(anchors).toEqual(copy);
  });
});

describe('entryIndexAt', () => {
  const qstamps = [0.5, 1, 1.5, 4];

  it('is -1 before the first value', () => {
    expect(entryIndexAt(qstamps, 0.49)).toBe(-1);
    expect(entryIndexAt(qstamps, 0)).toBe(-1);
    expect(entryIndexAt(qstamps, -3)).toBe(-1);
  });

  it('is the index of a value hit exactly', () => {
    qstamps.forEach((qstamp, index) => {
      expect(entryIndexAt(qstamps, qstamp)).toBe(index);
    });
  });

  it('is the index of the last value before a position between two values', () => {
    expect(entryIndexAt(qstamps, 0.75)).toBe(0);
    expect(entryIndexAt(qstamps, 1.49)).toBe(1);
    expect(entryIndexAt(qstamps, 3.99)).toBe(2);
  });

  it('is the last index after the last value', () => {
    expect(entryIndexAt(qstamps, 4.01)).toBe(3);
    expect(entryIndexAt(qstamps, 1000)).toBe(3);
  });

  it('is -1 for an empty list', () => {
    expect(entryIndexAt([], 2)).toBe(-1);
  });
});

describe('a click on an entry', () => {
  /** Thirds of a quarter do not survive the trip to seconds and back; the last two entries lie after the last anchor. */
  const uneven: [number, number][] = [
    [0, 6.1625],
    [1 / 3, 6.4],
    [2 / 3, 6.6417],
    [1, 6.9],
    [2, 7.675],
  ];
  const qstamps = [...uneven.map(([quarter]) => quarter), 2.5, 3];
  /** The entry Score.tsx shows at `seconds` after a click. */
  const shown = (hold: Hold | null, seconds: number) =>
    hold && holds(hold, seconds) ? hold.index : entryIndexAt(qstamps, secondsToQuarter(uneven, seconds));
  const click = (index: number): Hold => ({ index, seconds: quarterToSeconds(uneven, qstamps[index]) });

  it('would show an earlier entry for some entries without the hold', () => {
    const missed = qstamps.filter((_, index) => shown(null, click(index).seconds) !== index);
    expect(missed).toContain(3);
    expect(missed).toContain(2.5);
  });

  it('shows the clicked entry at the time it seeks to, for every entry including the last', () => {
    qstamps.forEach((_, index) => {
      const hold = click(index);
      expect(shown(hold, hold.seconds)).toBe(index);
    });
  });

  it('still shows it when the browser reports the time a few milliseconds off', () => {
    qstamps.forEach((_, index) => {
      const hold = click(index);
      expect(shown(hold, hold.seconds - 0.004)).toBe(index);
      expect(shown(hold, hold.seconds + 0.004)).toBe(index);
    });
  });

  it('lets go once the clock has moved on', () => {
    const hold = click(0);
    expect(holds(hold, hold.seconds + 0.06)).toBe(false);
    expect(holds(hold, hold.seconds - 0.06)).toBe(false);
    expect(shown(hold, 7.675)).toBe(4);
  });
});
