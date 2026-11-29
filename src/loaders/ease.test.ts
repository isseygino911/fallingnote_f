/*
 * easeProgress(shown, target, dtSeconds) moves the displayed fraction toward the reported one: it never
 * goes down, never passes the target and, called steadily, gets there within about a second.
 * All values are fractions 0..1.
 */
import { describe, expect, it } from 'vitest';
import { easeProgress } from './ease.ts';

const FRAME = 1 / 60;

/** Calls easeProgress once per frame for `seconds` and returns every shown value. */
function run(shown: number, target: number, seconds: number): number[] {
  const values: number[] = [];
  for (let t = 0; t < seconds; t += FRAME) {
    shown = easeProgress(shown, target, FRAME);
    values.push(shown);
  }
  return values;
}

describe('easeProgress', () => {
  it('moves toward a higher target', () => {
    const next = easeProgress(0, 0.5, FRAME);

    expect(next).toBeGreaterThan(0);
    expect(next).toBeLessThanOrEqual(0.5);
  });

  it('stays where it is when already at the target', () => {
    expect(easeProgress(0.5, 0.5, FRAME)).toBe(0.5);
  });

  it('never decreases, even when the target is lower than what is shown', () => {
    expect(easeProgress(0.6, 0.4, FRAME)).toBe(0.6);
    expect(easeProgress(0.6, 0, FRAME)).toBe(0.6);
  });

  it('never decreases across a run whose target jumps around', () => {
    let shown = 0;
    for (const target of [0.2, 0.8, 0.1, 0.5, 0.9, 0.3]) {
      for (let i = 0; i < 20; i++) {
        const next = easeProgress(shown, target, FRAME);
        expect(next).toBeGreaterThanOrEqual(shown);
        shown = next;
      }
    }
  });

  it('never exceeds the target, whatever the step', () => {
    for (const dt of [0.001, FRAME, 0.5, 5, 1000]) {
      for (const [shown, target] of [[0, 0.3], [0.29, 0.3], [0, 1], [0.99, 1]]) {
        expect(easeProgress(shown, target, dt)).toBeLessThanOrEqual(target);
      }
    }
  });

  it('reaches the target within one second of steady calls', () => {
    const values = run(0, 0.8, 1);

    expect(values.at(-1)).toBeCloseTo(0.8, 2);
  });

  it('reaches 1 within one second when the target is 1', () => {
    expect(run(0, 1, 1).at(-1)).toBeCloseTo(1, 2);
  });

  it('rises monotonically on the way to the target', () => {
    const values = run(0, 0.7, 1);

    values.forEach((value, i) => {
      expect(value).toBeGreaterThanOrEqual(i === 0 ? 0 : values[i - 1]);
      expect(value).toBeLessThanOrEqual(0.7);
    });
  });

  it('does not move when no time passes', () => {
    expect(easeProgress(0.2, 0.9, 0)).toBe(0.2);
  });

  it('keeps following a target that keeps rising', () => {
    let shown = 0;
    for (let i = 0; i < 120; i++) shown = easeProgress(shown, Math.min(1, i / 100), FRAME);

    expect(shown).toBeGreaterThan(0.9);
    expect(shown).toBeLessThanOrEqual(1);
  });
});
