import { describe, expect, it } from 'vitest';
import { FIRST_PITCH, isBlackKey, keyLayout, onKeyboard, pitchAt } from './keyboard.ts';

const WIDTH = 1040; // 52 white keys of 20
const key = (pitch: number) => keyLayout(WIDTH)[pitch - FIRST_PITCH];

describe('keyLayout', () => {
  it('lays out 88 keys, 52 white and 36 black', () => {
    const keys = keyLayout(WIDTH);
    expect(keys).toHaveLength(88);
    expect(keys.filter((k) => !k.black)).toHaveLength(52);
    expect(keys.filter((k) => k.black)).toHaveLength(36);
  });

  it('starts A0 at the left edge and ends C8 at the right edge', () => {
    expect(key(21)).toEqual({ x: 0, w: 20, black: false });
    const c8 = key(108);
    expect(c8.black).toBe(false);
    expect(c8.x + c8.w).toBeCloseTo(WIDTH);
  });

  it('tiles white keys with no gaps', () => {
    const whites = keyLayout(WIDTH).filter((k) => !k.black);
    whites.forEach((k, i) => expect(k.x).toBeCloseTo(i * 20));
  });

  it('puts middle C on the 24th white key', () => {
    expect(key(60)).toEqual({ x: 23 * 20, w: 20, black: false });
  });

  it('centres a narrower black key on the boundary between its white neighbours', () => {
    const cSharp4 = key(61);
    expect(cSharp4.black).toBe(true);
    expect(cSharp4.w).toBeCloseTo(12);
    expect(cSharp4.x + cSharp4.w / 2).toBeCloseTo(key(62).x);
    const aSharp0 = key(22);
    expect(aSharp0.x + aSharp0.w / 2).toBeCloseTo(20);
  });

  it('scales with the width', () => {
    expect(keyLayout(520)[60 - FIRST_PITCH]).toEqual({ x: 230, w: 10, black: false });
  });
});

describe('isBlackKey', () => {
  it('follows the piano pattern in every octave', () => {
    const blackInOctave = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11].filter((pc) => isBlackKey(60 + pc));
    expect(blackInOctave).toEqual([1, 3, 6, 8, 10]);
    expect(isBlackKey(22)).toBe(true);
    expect(isBlackKey(108)).toBe(false);
  });
});

describe('pitchAt', () => {
  const keys = keyLayout(520); // white keys of 10
  const c4ToD4 = 240;
  const eToF = 260;

  it('finds A0 at the left end', () => {
    expect(pitchAt(keys, 5, true)).toBe(21);
    expect(pitchAt(keys, 5, false)).toBe(21);
  });

  it('finds middle C in the middle of the 24th white key', () => {
    expect(pitchAt(keys, 23 * 10 + 5, true)).toBe(60);
    expect(pitchAt(keys, 23 * 10 + 5, false)).toBe(60);
  });

  it('finds the black key on a boundary only when onBlacks', () => {
    expect(pitchAt(keys, c4ToD4, true)).toBe(61);
    expect(pitchAt(keys, c4ToD4, false)).toBe(62);
  });

  it('finds the white key where no black key sits between two whites', () => {
    expect(pitchAt(keys, eToF, true)).toBe(65);
  });

  it('is null off either end', () => {
    expect(pitchAt(keys, -1, true)).toBeNull();
    expect(pitchAt(keys, 520, false)).toBeNull();
    expect(pitchAt(keys, 600, true)).toBeNull();
  });
});

describe('onKeyboard', () => {
  it('accepts A0 to C8 only', () => {
    expect(onKeyboard(21)).toBe(true);
    expect(onKeyboard(108)).toBe(true);
    expect(onKeyboard(20)).toBe(false);
    expect(onKeyboard(109)).toBe(false);
  });
});
