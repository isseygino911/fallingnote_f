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
    expect(live.frame(3).notes).toEqual([{ t: 3, d: 2, p: 60, v: 0.5 }]);
  });

  it('draws a released note ahead of now by how long ago it ended', () => {
    const live = new LiveNotes(5);
    live.press(60, 0.5, 1);
    live.release(60, 2);
    expect(live.frame(3).notes).toEqual([{ t: 4, d: 1, p: 60, v: 0.5 }]);
  });

  it('gives a note a minimum length of 0.01', () => {
    const live = new LiveNotes(5);
    live.press(60, 1, 1);
    live.release(60, 1);
    live.press(62, 1, 2);
    const [released, held] = live.frame(2).notes;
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
    expect(live.frame(4).notes.map((note) => note.p)).toEqual([62, 64, 60]);
  });

  it('drops notes released more than `keep` seconds ago', () => {
    const live = new LiveNotes(2);
    live.press(60, 1, 0);
    live.release(60, 1);
    live.press(62, 1, 0);
    live.release(62, 2.5);
    expect(live.frame(3).notes.map((note) => note.p)).toEqual([62]);
    expect(live.frame(10)).toEqual({ notes: [], voices: [] });
  });

  it('keeps a held note however long it is held', () => {
    const live = new LiveNotes(2);
    live.press(60, 1, 0);
    expect(live.frame(100).notes).toHaveLength(1);
    expect(live.held()).toEqual([60]);
  });

  it('ends the earlier note when the same pitch is pressed again', () => {
    const live = new LiveNotes(5);
    live.press(60, 0.4, 1);
    live.press(60, 0.8, 2);
    expect(live.held()).toEqual([60]);
    expect(live.frame(3).notes).toEqual([
      { t: 3, d: 1, p: 60, v: 0.8 },
      { t: 4, d: 1, p: 60, v: 0.4 },
    ]);
  });

  describe('voices', () => {
    it('gives a live note the left hand below middle C and the right hand from it', () => {
      const live = new LiveNotes(5);
      live.press(59, 1, 0);
      live.press(60, 1, 1);
      live.release(59, 2);
      const { notes, voices } = live.frame(3);
      expect(notes.map((note) => note.p)).toEqual([60, 59]);
      expect(voices).toEqual(['R', 'L']);
    });

    it('gives a loop note the loop voice at any pitch', () => {
      const live = new LiveNotes(5);
      live.press(48, 1, 0, 'loop');
      live.press(72, 1, 1, 'loop');
      live.release(48, 2, 'loop');
      expect(live.frame(3).voices).toEqual(['loop', 'loop']);
    });

    it('gives a sheet note the sheet voice at any pitch', () => {
      const live = new LiveNotes(5);
      live.press(48, 1, 0, 'sheet');
      live.press(72, 1, 1, 'sheet');
      live.release(48, 2, 'sheet');
      expect(live.frame(3).voices).toEqual(['sheet', 'sheet']);
    });

    it('lists a voice for each note, in the order of the notes', () => {
      const live = new LiveNotes(5);
      live.press(48, 1, 0);
      live.release(48, 1);
      live.press(72, 1, 2, 'loop');
      live.release(72, 3.5, 'loop');
      live.press(64, 1, 3);
      const { notes, voices } = live.frame(4);
      expect(notes.map((note) => note.p)).toEqual([64, 72, 48]);
      expect(voices).toEqual(['R', 'loop', 'L']);
    });
  });

  describe('live and loop notes at the same pitch', () => {
    it('does not end the loop note when the live key is released', () => {
      const live = new LiveNotes(5);
      live.press(60, 1, 0, 'loop');
      live.press(60, 1, 0);
      live.release(60, 1);
      const { notes, voices } = live.frame(2);
      const loop = notes[voices.indexOf('loop')];
      expect(loop).toEqual({ t: 2, d: 2, p: 60, v: 1 });
    });

    it('does not end the live note when the loop note is released', () => {
      const live = new LiveNotes(5);
      live.press(60, 1, 0);
      live.press(60, 1, 0, 'loop');
      live.release(60, 1, 'loop');
      expect(live.held()).toEqual([60]);
      const { notes, voices } = live.frame(2);
      expect(notes[voices.indexOf('R')]).toEqual({ t: 2, d: 2, p: 60, v: 1 });
    });

    it('does not end the live note when the loop strikes the same pitch again', () => {
      const live = new LiveNotes(5);
      live.press(60, 1, 0);
      live.press(60, 1, 1, 'loop');
      live.press(60, 1, 2, 'loop');
      expect(live.held()).toEqual([60]);
    });
  });

  describe('live and sheet notes at the same pitch', () => {
    it('does not end the sheet note when the live key is released', () => {
      const live = new LiveNotes(5);
      live.press(60, 1, 0, 'sheet');
      live.press(60, 1, 0);
      live.release(60, 1);
      const { notes, voices } = live.frame(2);
      expect(notes[voices.indexOf('sheet')]).toEqual({ t: 2, d: 2, p: 60, v: 1 });
    });

    it('does not end the live note when the sheet note is released', () => {
      const live = new LiveNotes(5);
      live.press(60, 1, 0);
      live.press(60, 1, 0, 'sheet');
      live.release(60, 1, 'sheet');
      expect(live.held()).toEqual([60]);
      const { notes, voices } = live.frame(2);
      expect(notes[voices.indexOf('R')]).toEqual({ t: 2, d: 2, p: 60, v: 1 });
    });
  });

  it('leaves loop notes out of held', () => {
    const live = new LiveNotes(5);
    live.press(60, 1, 0, 'loop');
    live.press(64, 1, 0);
    expect(live.held()).toEqual([64]);
  });

  it('leaves sheet notes out of held', () => {
    const live = new LiveNotes(5);
    live.press(60, 1, 0, 'sheet');
    live.press(64, 1, 0);
    live.press(67, 1, 0, 'loop');
    expect(live.held()).toEqual([64]);
  });
});
