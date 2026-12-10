import { describe, expect, it, vi } from 'vitest';
import { faderGain } from './desk.ts';

// desk.ts imports tone, which needs Web Audio; only the pure faderGain is under test.
vi.mock('tone', () => ({}));

describe('faderGain', () => {
  it('is silent at the bottom and unity at the top', () => {
    expect(faderGain(0)).toBe(0);
    expect(faderGain(1)).toBe(1);
  });

  it('follows a curve, a half fader being a quarter of the gain', () => {
    expect(faderGain(0.5)).toBe(0.25);
  });

  it('rises with the fader', () => {
    const gains = [0, 0.1, 0.25, 0.5, 0.75, 0.9, 1].map(faderGain);
    expect(gains).toEqual([...gains].sort((a, b) => a - b));
    expect(new Set(gains).size).toBe(gains.length);
  });
});
