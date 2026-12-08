import { describe, expect, it } from 'vitest';
import { dropLabel, nearestTime, staffPitch, xAt, type Anchor } from './sheetDrop.ts';

/** A bar of 16 sixteenths drawn evenly across 160 pixels. */
const EVEN: Anchor[] = [
  { at: 0, x: 0 },
  { at: 16, x: 160 },
];

describe('staffPitch', () => {
  it.each([
    [1, 0, 64],
    [1, 8, 77],
    [1, -2, 60],
    [2, 0, 43],
    [2, 8, 57],
    [2, 10, 60],
  ] as const)('puts staff %i step %i on key %i', (staff, steps, pitch) => {
    expect(staffPitch(staff, steps)).toBe(pitch);
  });
});

describe('xAt', () => {
  const uneven: Anchor[] = [
    { at: 0, x: 0 },
    { at: 4, x: 100 },
    { at: 8, x: 110 },
  ];

  it('is the anchor x at an anchor time', () => {
    expect(xAt(4, uneven)).toBe(100);
  });

  it('interpolates linearly between the anchors around the time', () => {
    expect(xAt(8, EVEN)).toBe(80);
    expect(xAt(2, uneven)).toBe(50);
    expect(xAt(6, uneven)).toBe(105);
  });

  it('stays at the nearer end beyond the anchors', () => {
    expect(xAt(-5, uneven)).toBe(0);
    expect(xAt(20, uneven)).toBe(110);
  });

  it('does not need the anchors in order', () => {
    expect(xAt(6, [uneven[2], uneven[0], uneven[1]])).toBe(105);
  });
});

describe('nearestTime', () => {
  it('picks the grid time drawn nearest x', () => {
    expect(nearestTime(73, EVEN, 0, 16, 1)).toBe(7);
  });

  it('only picks times on the grid', () => {
    expect(nearestTime(73, EVEN, 0, 16, 4)).toBe(8);
  });

  it('counts from `from`', () => {
    expect(nearestTime(0, EVEN, 4, 16, 4)).toBe(4);
  });

  it('never picks `to`, however far right x is', () => {
    expect(nearestTime(500, EVEN, 0, 16, 1)).toBe(15);
    expect(nearestTime(500, EVEN, 0, 16, 4)).toBe(12);
  });

  it('follows where the times are drawn, not their spacing in time', () => {
    const squeezed: Anchor[] = [
      { at: 0, x: 0 },
      { at: 4, x: 100 },
      { at: 8, x: 110 },
    ];
    expect(nearestTime(108, squeezed, 0, 8, 1)).toBe(7);
  });
});

describe('dropLabel', () => {
  it.each([
    [64, 20, '4/4', 'E4 · bar 2 · beat 2'],
    [60, 2, '4/4', 'C4 · bar 1 · beat 1.5'],
    [67, 6, '6/8', 'G4 · bar 1 · beat 2'],
    [67, 15, '6/8', 'G4 · bar 2 · beat 1.5'],
    [61, 0, '4/4', 'C♯4 · bar 1 · beat 1'],
  ] as const)('labels key %i at %i in %s as %s', (pitch, at, signature, label) => {
    expect(dropLabel(pitch, at, signature)).toBe(label);
  });
});
