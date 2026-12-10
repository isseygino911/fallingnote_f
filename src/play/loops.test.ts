import { describe, expect, it } from 'vitest';
import { bake, gridTicks, meter, nextBar, pedalled, type LoopNote, type Take, SWINGS, swingDelay } from './loops.ts';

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

  describe('what the snap moved', () => {
    it('keeps how far after its tick a snapped note was played, negative for before', () => {
      const baked = bakeAt([take(FROM + 10), take(FROM + 180)], FROM + BAR, 192);
      expect(baked?.notes.map((n) => [n.tick, n.late])).toEqual([
        [0, 10],
        [192, -12],
      ]);
    });

    it('keeps none for a note played on the grid, or with no grid', () => {
      expect(bakeAt([take(FROM + 192)], FROM + BAR, 192)?.notes[0]).not.toHaveProperty('late');
      expect(bakeAt([take(FROM + 10)], FROM + BAR)?.notes[0]).not.toHaveProperty('late');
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

    it('is rounded to a whole tick with no grid', () => {
      const baked = bakeAt([take(FROM + 50.25, null, 60), take(FROM + 80.75, null, 62)], FROM + BAR, 0);
      expect(baked?.notes.map((n) => n.tick)).toEqual([50, 81]);
    });

    it('is a whole tick for a take a fraction before `from`', () => {
      expect(bakeAt([take(FROM - 0.25)], FROM + BAR, 0)?.notes[0].tick).toBe(0);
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

    it('is a whole tick when the note starts and ends on fractions of one, with no grid', () => {
      const note = bakeAt([take(FROM + 10.25, FROM + 100.5)], FROM + BAR, 0)?.notes[0];
      expect(note).toMatchObject({ tick: 10, duration: 90 });
    });

    it('is still at least 1 when a piano note lasts a fraction of a tick', () => {
      const note = bakeAt([take(FROM + 10.25, FROM + 10.5)], FROM + BAR, 0)?.notes[0];
      expect(note?.duration).toBe(1);
    });

    it('is a whole tick for a note still sounding at a fractional `to`', () => {
      const note = bakeAt([take(FROM + 10)], FROM + 200.5)?.notes[0];
      expect(Number.isInteger(note?.duration)).toBe(true);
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

describe('pedalled', () => {
  /** a note one tick long unless it says otherwise, so only the way to the bar line decides */
  const piano = (tick: number, duration = 1): LoopNote => ({ tick, duration, pitch: 60, drum: false, velocity: 1 });

  it.each([
    [96, 672],
    [800, 736],
    [767, 1],
    [1535, 1],
  ])('rings a note at tick %i for %i ticks, to the next bar line', (tick, expected) => {
    expect(pedalled(piano(tick), BAR)).toBe(expected);
  });

  it('rings a note on a bar line for the whole bar, since the pedal lifts at the bar line after it', () => {
    expect(pedalled(piano(0), BAR)).toBe(BAR);
    expect(pedalled(piano(768), BAR)).toBe(BAR);
  });

  it('keeps a written duration longer than the way to the bar line', () => {
    expect(pedalled(piano(700, 500), BAR)).toBe(500);
  });

  it('is never shorter than written, even for a note that ends exactly at the bar line', () => {
    expect(pedalled(piano(96, 672), BAR)).toBe(672);
  });

  it('counts bars of the given length', () => {
    expect(pedalled(piano(100), 576)).toBe(476);
  });
});

describe('swingDelay', () => {
  it('delays nothing when swing is off, whatever the tick', () => {
    for (const tick of [0, 48, 96, 144, 500]) expect(swingDelay(tick, PPQ, 50, '4/4')).toBe(0);
  });

  it('leaves a note on the beat where it is, at every swing', () => {
    for (const swing of SWINGS) for (const tick of [0, PPQ, 5 * PPQ]) expect(swingDelay(tick, PPQ, swing, '4/4')).toBe(0);
  });

  it('plays the off-beat eighth at the swing percent of the beat', () => {
    // the off-beat is half a beat in: 96 of 192 ticks; at 67% it is heard at about 129
    expect(swingDelay(PPQ / 2, PPQ, 67, '4/4')).toBe(Math.round(0.67 * PPQ - PPQ / 2));
    expect(swingDelay(PPQ + PPQ / 2, PPQ, 62, '4/4')).toBe(Math.round(0.62 * PPQ - PPQ / 2));
  });

  it('is never negative and keeps the notes of a beat in order', () => {
    for (const swing of SWINGS) {
      let last = -1;
      for (let tick = 0; tick < PPQ; tick += 6) {
        const delay = swingDelay(tick, PPQ, swing, '4/4');
        expect(delay).toBeGreaterThanOrEqual(0);
        expect(tick + delay).toBeGreaterThan(last);
        last = tick + delay;
      }
      // and the next beat is not reached
      expect(last).toBeLessThan(PPQ);
    }
  });

  it('swings the meters counted in quarters and leaves 6/8 straight', () => {
    expect(swingDelay(PPQ / 2, PPQ, 67, '3/4')).toBeGreaterThan(0);
    expect(swingDelay(PPQ / 2, PPQ, 67, '2/4')).toBeGreaterThan(0);
    expect(swingDelay(PPQ / 2, PPQ, 67, '6/8')).toBe(0);
  });
});
