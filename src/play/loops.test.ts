import { describe, expect, it } from 'vitest';
import { bake, gridTicks, meter, nextBar, type Take } from './loops.ts';

const PPQ = 192;
const BAR = 768;
const FROM = 768;

function take(start: number, end: number | null = null, pitch = 60, velocity = 0.5, drum = false): Take {
  return { pitch, drum, velocity, start, end };
}

/** Bakes in 4/4 from the bar line at FROM, with no snapping unless `grid` says so. */
function bakeAt(takes: Take[], to: number, grid = 0) {
  return bake(takes, FROM, to, BAR, grid, PPQ);
}

describe('meter', () => {
  it('counts four quarter beats in 4/4', () => {
    expect(meter('4/4', PPQ)).toEqual({ beats: 4, beatTicks: 192, barTicks: 768, accents: [0] });
  });

  it('sizes the bar of 3/4 and 2/4', () => {
    expect(meter('3/4', PPQ).barTicks).toBe(576);
    expect(meter('2/4', PPQ).barTicks).toBe(384);
  });

  it('counts six eighth beats in 6/8, accenting the fourth', () => {
    expect(meter('6/8', PPQ)).toEqual({ beats: 6, beatTicks: 96, barTicks: 576, accents: [0, 3] });
  });
});

describe('gridTicks', () => {
  it('is 0 when quantize is off', () => {
    expect(gridTicks('Off', PPQ)).toBe(0);
  });

  it('is a quarter, eighth or sixteenth of a whole note', () => {
    expect(gridTicks('1/4', PPQ)).toBe(192);
    expect(gridTicks('1/8', PPQ)).toBe(96);
    expect(gridTicks('1/16', PPQ)).toBe(48);
  });
});

describe('nextBar', () => {
  it.each([
    [0, 768],
    [767, 768],
    [768, 1536],
  ])('after tick %i comes %i', (tick, expected) => {
    expect(nextBar(tick, BAR)).toBe(expected);
  });
});

describe('bake', () => {
  describe('length', () => {
    it('is at least one bar', () => {
      expect(bakeAt([take(FROM)], FROM + 1)?.bars).toBe(1);
    });

    it('is exactly two bars when two bars were played', () => {
      expect(bakeAt([take(FROM)], FROM + 2 * BAR)?.bars).toBe(2);
    });

    it('rounds up to a third bar one tick into it', () => {
      expect(bakeAt([take(FROM)], FROM + 2 * BAR + 1)?.bars).toBe(3);
    });
  });

  describe('which takes count', () => {
    it('is null when nothing was played', () => {
      expect(bakeAt([], FROM + BAR)).toBeNull();
    });

    it('is null when no take falls in range', () => {
      const takes = [take(FROM - PPQ / 4 - 1), take(FROM + BAR), take(FROM + BAR + 10)];
      expect(bakeAt(takes, FROM + BAR)).toBeNull();
    });

    it('drops a take that starts at `to`, keeps one just before', () => {
      const baked = bakeAt([take(FROM + 99, null, 62), take(FROM + 100, null, 64)], FROM + 100);
      expect(baked?.notes.map((n) => n.pitch)).toEqual([62]);
    });

    it('moves a take up to a sixteenth early onto tick 0', () => {
      const baked = bakeAt([take(FROM - PPQ / 4)], FROM + BAR);
      expect(baked?.notes[0].tick).toBe(0);
    });

    it('drops a take more than a sixteenth early', () => {
      const baked = bakeAt([take(FROM - PPQ / 4 - 1, null, 62), take(FROM, null, 64)], FROM + BAR);
      expect(baked?.notes.map((n) => n.pitch)).toEqual([64]);
    });
  });

  describe('start', () => {
    it('is relative to `from`', () => {
      expect(bakeAt([take(FROM + 100)], FROM + BAR)?.notes[0].tick).toBe(100);
    });

    it('is left alone with no grid', () => {
      expect(bakeAt([take(FROM + 50)], FROM + BAR, 0)?.notes[0].tick).toBe(50);
    });

    it('snaps up to the nearest grid line', () => {
      const baked = bakeAt([take(FROM + 50), take(FROM + 150)], FROM + BAR, 96);
      expect(baked?.notes.map((n) => n.tick)).toEqual([96, 192]);
    });

    it('snaps down when nearer the earlier grid line', () => {
      expect(bakeAt([take(FROM + 40)], FROM + BAR, 96)?.notes[0].tick).toBe(0);
    });

    it('wraps to 0 when snapped onto the loop length', () => {
      expect(bakeAt([take(FROM + 760)], FROM + BAR, 96)?.notes[0].tick).toBe(0);
    });
  });

  describe('duration', () => {
    it('lasts from start to end', () => {
      expect(bakeAt([take(FROM + 10, FROM + 100)], FROM + BAR)?.notes[0].duration).toBe(90);
    });

    it('lasts until `to` while the note still sounds', () => {
      expect(bakeAt([take(FROM + 10)], FROM + 200)?.notes[0].duration).toBe(190);
    });

    it('is cut at `to` when the note ended after it', () => {
      expect(bakeAt([take(FROM + 10, FROM + 900)], FROM + 200)?.notes[0].duration).toBe(190);
    });

    it('counts an early take from `from`', () => {
      expect(bakeAt([take(FROM - 20, FROM + 30)], FROM + BAR)?.notes[0].duration).toBe(30);
    });

    it('is cut so the note ends with the loop', () => {
      const note = bakeAt([take(FROM + 660)], FROM + BAR, 96)?.notes[0];
      expect(note).toMatchObject({ tick: 672, duration: 96 });
    });

    it('is at least 1', () => {
      expect(bakeAt([take(FROM - 10, FROM - 5)], FROM + BAR)?.notes[0].duration).toBe(1);
    });

    it('is 1 for a drum hit, which ends where it starts', () => {
      const hit = take(FROM + 100, FROM + 100, 3, 0.9, true);
      expect(bakeAt([hit], FROM + BAR)?.notes[0]).toMatchObject({ tick: 100, duration: 1 });
    });
  });

  it('sorts the notes by tick', () => {
    const baked = bakeAt([take(FROM + 300, null, 64), take(FROM + 100, null, 60), take(FROM + 200, null, 62)], FROM + BAR);
    expect(baked?.notes.map((n) => n.pitch)).toEqual([60, 62, 64]);
  });

  it('carries pitch and velocity through', () => {
    const baked = bakeAt([take(FROM, null, 67, 0.7)], FROM + BAR);
    expect(baked?.notes[0]).toMatchObject({ pitch: 67, velocity: 0.7, drum: false });
  });

  it('carries the drum flag through, with the pad as the pitch', () => {
    const baked = bakeAt([take(FROM, FROM, 5, 0.6, true), take(FROM + 100, null, 60)], FROM + BAR);
    expect(baked?.notes.map((n) => [n.pitch, n.drum])).toEqual([
      [5, true],
      [60, false],
    ]);
  });

  it('turns four sloppy beats of C–G–A–G into one bar on the beats', () => {
    const takes = [take(768, null, 60), take(768 + 190, null, 67), take(768 + 390, null, 69), take(768 + 570, null, 67)];
    const baked = bake(takes, 768, 1500, BAR, 96, PPQ);
    expect(baked?.bars).toBe(1);
    expect(baked?.notes.map((n) => n.tick)).toEqual([0, 192, 384, 576]);
  });
});
