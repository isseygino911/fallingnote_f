import { describe, expect, it } from 'vitest';
import { Dampers } from './dampers.ts';

describe('Dampers', () => {
  it('stops a sound when its key comes up with the pedal up', () => {
    const dampers = new Dampers();
    dampers.press(60);
    expect(dampers.release(60)).toBe(true);
  });

  it('keeps a sound ringing when its key comes up with the pedal down', () => {
    const dampers = new Dampers();
    dampers.setPedal(true);
    dampers.press(60);
    expect(dampers.release(60)).toBe(false);
  });

  it('stops the sounds of released keys when the pedal comes up', () => {
    const dampers = new Dampers();
    dampers.setPedal(true);
    dampers.press(60);
    dampers.press(64);
    dampers.release(60);
    dampers.release(64);
    expect(dampers.setPedal(false).sort()).toEqual([60, 64]);
  });

  it('does not stop a key still down when the pedal comes up', () => {
    const dampers = new Dampers();
    dampers.setPedal(true);
    dampers.press(60);
    dampers.press(64);
    dampers.release(60);
    expect(dampers.setPedal(false)).toEqual([60]);
  });

  it('stops each sound only once', () => {
    const dampers = new Dampers();
    dampers.setPedal(true);
    dampers.press(60);
    dampers.release(60);
    dampers.setPedal(false);
    expect(dampers.setPedal(false)).toEqual([]);
  });

  it('stops nothing when the pedal goes down', () => {
    const dampers = new Dampers();
    dampers.press(60);
    expect(dampers.setPedal(true)).toEqual([]);
  });
});
