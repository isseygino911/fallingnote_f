import { describe, expect, it } from 'vitest';
import { LiveNotes } from './liveNotes.ts';

describe('LiveNotes', () => {
  it('lists the pitches held down, low to high', () => {
    const live = new LiveNotes(5);
    live.press(64, 1, 0);
    live.press(60, 1, 0.1);
    live.press(62, 1, 0.2);
    live.release(62, 0.3);
    expect(live.held()).toEqual([60, 64]);
  });

  it('draws a held note starting at now, as long as it has been down', () => {
    const live = new LiveNotes(5);
    live.press(60, 0.5, 1);
    expect(live.frame(3)).toEqual([{ t: 3, d: 2, p: 60, v: 0.5 }]);
  });

  it('draws a released note ahead of now by how long ago it ended', () => {
    const live = new LiveNotes(5);
    live.press(60, 0.5, 1);
    live.release(60, 2);
    expect(live.frame(3)).toEqual([{ t: 4, d: 1, p: 60, v: 0.5 }]);
  });

  it('gives a note a minimum length of 0.01', () => {
    const live = new LiveNotes(5);
    live.press(60, 1, 1);
    live.release(60, 1);
    live.press(62, 1, 2);
    const [released, held] = live.frame(2);
    expect(released.d).toBe(0.01);
    expect(held.d).toBe(0.01);
  });

  it('sorts the notes by t', () => {
    const live = new LiveNotes(10);
    live.press(60, 1, 0);
    live.release(60, 1);
    live.press(62, 1, 2);
    live.press(64, 1, 3);
    live.release(64, 3.5);
    expect(live.frame(4).map((note) => note.p)).toEqual([62, 64, 60]);
  });

  it('drops notes released more than `keep` seconds ago', () => {
    const live = new LiveNotes(2);
    live.press(60, 1, 0);
    live.release(60, 1);
    live.press(62, 1, 0);
    live.release(62, 2.5);
    expect(live.frame(3).map((note) => note.p)).toEqual([62]);
    expect(live.frame(10)).toEqual([]);
  });

  it('keeps a held note however long it is held', () => {
    const live = new LiveNotes(2);
    live.press(60, 1, 0);
    expect(live.frame(100)).toHaveLength(1);
    expect(live.held()).toEqual([60]);
  });

  it('ends the earlier note when the same pitch is pressed again', () => {
    const live = new LiveNotes(5);
    live.press(60, 0.4, 1);
    live.press(60, 0.8, 2);
    expect(live.held()).toEqual([60]);
    expect(live.frame(3)).toEqual([
      { t: 3, d: 1, p: 60, v: 0.8 },
      { t: 4, d: 1, p: 60, v: 0.4 },
    ]);
  });
});
