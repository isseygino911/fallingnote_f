import { describe, expect, it } from 'vitest';
import { loopFromPoints, positionAfter, setLoopPoint, wrapLoop } from './clock.ts';

const loop = { a: 10, b: 14 };

describe('wrapLoop', () => {
  it('leaves time alone without a loop or before B', () => {
    expect(wrapLoop(99, null)).toBe(99);
    expect(wrapLoop(3, loop)).toBe(3);
    expect(wrapLoop(13.99, loop)).toBe(13.99);
  });

  it('jumps back to A on reaching B', () => {
    expect(wrapLoop(14, loop)).toBe(10);
  });

  it('carries the overshoot past B into the loop', () => {
    expect(wrapLoop(14.5, loop)).toBeCloseTo(10.5);
    expect(wrapLoop(19, loop)).toBeCloseTo(11); // more than one loop length late
  });
});

describe('positionAfter', () => {
  it('advances by elapsed time scaled by speed', () => {
    expect(positionAfter(2, 4, 1, null, 100)).toBe(6);
    expect(positionAfter(2, 4, 0.5, null, 100)).toBe(4);
    expect(positionAfter(2, 4, 1.5, null, 100)).toBe(8);
  });

  it('stops at the end of the song', () => {
    expect(positionAfter(95, 30, 1, null, 100)).toBe(100);
  });

  it('wraps inside the loop', () => {
    expect(positionAfter(13, 2, 1, loop, 100)).toBeCloseTo(11);
    expect(positionAfter(13, 4, 0.5, loop, 100)).toBeCloseTo(11);
  });

  it('wraps at once when started beyond B', () => {
    expect(positionAfter(20, 0, 1, loop, 100)).toBeCloseTo(12);
  });
});

describe('setLoopPoint', () => {
  const none = { a: null, b: null };

  it('sets A then B', () => {
    const withA = setLoopPoint(none, 'a', 10);
    expect(withA).toEqual({ a: 10, b: null });
    expect(setLoopPoint(withA, 'b', 14)).toEqual({ a: 10, b: 14 });
  });

  it('moves either end of an existing section', () => {
    expect(setLoopPoint({ a: 10, b: 14 }, 'a', 12)).toEqual({ a: 12, b: 14 });
    expect(setLoopPoint({ a: 10, b: 14 }, 'b', 20)).toEqual({ a: 10, b: 20 });
  });

  it('drops the other end when the section would be inverted or too short', () => {
    expect(setLoopPoint({ a: 10, b: 14 }, 'a', 15)).toEqual({ a: 15, b: null });
    expect(setLoopPoint({ a: 10, b: 14 }, 'b', 8)).toEqual({ a: null, b: 8 });
    expect(setLoopPoint({ a: 10, b: null }, 'b', 10.1)).toEqual({ a: null, b: 10.1 });
  });

  it('does not mutate its input', () => {
    const points = { a: 10, b: 14 };
    setLoopPoint(points, 'a', 11);
    expect(points).toEqual({ a: 10, b: 14 });
  });
});

describe('loopFromPoints', () => {
  it('needs both ends', () => {
    expect(loopFromPoints({ a: 10, b: 14 })).toEqual({ a: 10, b: 14 });
    expect(loopFromPoints({ a: 10, b: null })).toBeNull();
    expect(loopFromPoints({ a: null, b: 14 })).toBeNull();
    expect(loopFromPoints({ a: 0, b: 14 })).toEqual({ a: 0, b: 14 });
  });
});
