import { describe, expect, it } from 'vitest';
import { OctaveShift } from './octaveShift.ts';

describe('OctaveShift', () => {
  it('plays a key unchanged at octave 0', () => {
    const shift = new OctaveShift();
    expect(shift.press(60)).toBe(60);
  });

  it('plays a key an octave up at octave 1', () => {
    const shift = new OctaveShift();
    shift.octave = 1;
    expect(shift.press(60)).toBe(72);
  });

  it('plays a key an octave down at octave -1', () => {
    const shift = new OctaveShift();
    shift.octave = -1;
    expect(shift.press(60)).toBe(48);
  });

  it('plays the top key at octave 0', () => {
    const shift = new OctaveShift();
    expect(shift.press(108)).toBe(108);
  });

  it('plays nothing when the shift goes above the top key', () => {
    const shift = new OctaveShift();
    shift.octave = 1;
    expect(shift.press(100)).toBeNull();
  });

  it('plays nothing when the shift goes below the bottom key', () => {
    const shift = new OctaveShift();
    shift.octave = -1;
    expect(shift.press(25)).toBeNull();
  });

  it('releases the pitch the key was struck at', () => {
    const shift = new OctaveShift();
    shift.octave = 1;
    shift.press(60);
    expect(shift.release(60)).toBe(72);
  });

  it('releases the struck pitch even after the octave changed', () => {
    const shift = new OctaveShift();
    shift.octave = 1;
    shift.press(60);
    shift.octave = -1;
    expect(shift.release(60)).toBe(72);
  });

  it('releases nothing for a key never pressed', () => {
    const shift = new OctaveShift();
    expect(shift.release(60)).toBeNull();
  });

  it('releases nothing for a key whose press played nothing', () => {
    const shift = new OctaveShift();
    shift.octave = 1;
    shift.press(100);
    expect(shift.release(100)).toBeNull();
  });

  it('releases a key only once', () => {
    const shift = new OctaveShift();
    shift.press(60);
    shift.release(60);
    expect(shift.release(60)).toBeNull();
  });
});
