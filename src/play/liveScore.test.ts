import { describe, expect, it } from 'vitest';
import { gridSixteenths, LiveScore, noteLengths, scoreXml, type ScoreNote, type ScoreTime } from './liveScore.ts';

const FOUR_FOUR: ScoreTime = { bpm: 120, signature: '4/4' };

const note = (pitch: number, start: number, end: number): ScoreNote => ({ pitch, start, end });

const count = (text: string, part: string) => text.split(part).length - 1;

/** Each bar's treble and bass XML, without the first bar's attributes and tempo. */
function bars(xml: string): { treble: string; bass: string }[] {
  return xml
    .split(/<measure number="\d+">/)
    .slice(1)
    .map((measure) => {
      const [treble, bass] = measure.replace(/<attributes>.*<\/direction>/, '').split(/<backup>.*?<\/backup>/);
      return { treble, bass };
    });
}

describe('gridSixteenths', () => {
  it.each([
    ['Off', 1],
    ['1/16', 1],
    ['1/8', 2],
    ['1/4', 4],
  ] as const)('maps %s to %i sixteenths', (quantize, sixteenths) => {
    expect(gridSixteenths(quantize)).toBe(sixteenths);
  });
});

describe('noteLengths', () => {
  it.each([
    [0, 4, 4, [4]],
    [0, 16, 4, [16]],
    [0, 5, 4, [4, 1]],
    [2, 4, 4, [2, 2]],
    [0, 12, 6, [12]],
  ])('writes %i + %i sixteenths in a beat of %i as %j', (at, length, beat, expected) => {
    expect(noteLengths(at, length, beat)).toEqual(expected);
  });
});

describe('LiveScore', () => {
  it('starts empty with no time', () => {
    const score = new LiveScore();
    expect(score.empty).toBe(true);
    expect(score.time).toBeNull();
  });

  it('takes its time from the first press only', () => {
    const score = new LiveScore();
    score.press(60, 1, FOUR_FOUR);
    score.press(62, 2, { bpm: 60, signature: '3/4' });
    expect(score.time).toEqual(FOUR_FOUR);
    expect(score.empty).toBe(false);
  });

  it('makes the first note the downbeat of bar 1 when no beat is running', () => {
    const score = new LiveScore();
    score.press(60, 10, FOUR_FOUR);
    score.release(60, 10.5);
    expect(score.notes(11)).toEqual([note(60, 0, 1)]);
  });

  it('puts the first note after the bar line by intoBar seconds', () => {
    const score = new LiveScore();
    score.press(60, 10, FOUR_FOUR, 0.5);
    score.release(60, 10.5);
    expect(score.notes(11)).toEqual([note(60, 1, 2)]);
  });

  it('converts seconds to quarters with the first note\'s bpm', () => {
    const score = new LiveScore();
    score.press(60, 0, { bpm: 60, signature: '4/4' });
    score.press(62, 2, { bpm: 240, signature: '4/4' });
    score.release(62, 3);
    expect(score.notes(4)[1]).toEqual(note(62, 2, 3));
  });

  it('extends a sounding note to now', () => {
    const score = new LiveScore();
    score.press(60, 0, FOUR_FOUR);
    expect(score.notes(1.5)).toEqual([note(60, 0, 3)]);
    expect(score.notes(2)).toEqual([note(60, 0, 4)]);
  });

  it('ends the earlier note when a sounding pitch is pressed again', () => {
    const score = new LiveScore();
    score.press(60, 0, FOUR_FOUR);
    score.press(60, 1, FOUR_FOUR);
    expect(score.notes(2)).toEqual([note(60, 0, 2), note(60, 2, 4)]);
  });

  it('ends only the released pitch', () => {
    const score = new LiveScore();
    score.press(60, 0, FOUR_FOUR);
    score.press(64, 0, FOUR_FOUR);
    score.release(60, 1);
    expect(score.notes(2)).toEqual([note(60, 0, 2), note(64, 0, 4)]);
  });

  it('empties and forgets its time on clear, so the next note sets it again', () => {
    const score = new LiveScore();
    score.press(60, 5, FOUR_FOUR);
    score.clear();
    expect(score.empty).toBe(true);
    expect(score.time).toBeNull();
    expect(score.notes(6)).toEqual([]);

    score.press(62, 20, { bpm: 60, signature: '3/4' });
    expect(score.time).toEqual({ bpm: 60, signature: '3/4' });
    expect(score.notes(21)).toEqual([note(62, 0, 1)]);
  });
});

describe('scoreXml', () => {
  it('is a MusicXML partwise score for one piano part', () => {
    const xml = scoreXml([note(60, 0, 1)], FOUR_FOUR, 1);
    expect(xml.startsWith('<?xml version="1.0" encoding="UTF-8"?><score-partwise')).toBe(true);
    expect(xml).toContain('<part-name/>');
    expect(xml.endsWith('</part></score-partwise>')).toBe(true);
  });

  it('writes a G clef on staff 1 and an F clef on staff 2', () => {
    const xml = scoreXml([], FOUR_FOUR, 1);
    expect(xml).toContain('<staves>2</staves>');
    expect(xml).toContain('<clef number="1"><sign>G</sign><line>2</line></clef>');
    expect(xml).toContain('<clef number="2"><sign>F</sign><line>4</line></clef>');
  });

  it('puts notes from middle C up on staff 1 and lower notes on staff 2', () => {
    const [{ treble, bass }] = bars(scoreXml([note(60, 0, 1), note(59, 0, 1)], FOUR_FOUR, 1));
    expect(treble).toContain('<step>C</step><octave>4</octave>');
    expect(treble).toContain('<staff>1</staff>');
    expect(treble).not.toContain('<step>B</step>');
    expect(bass).toContain('<step>B</step><octave>3</octave>');
    expect(bass).toContain('<staff>2</staff>');
    expect(bass).not.toContain('<step>C</step>');
  });

  it('writes the time signature and metronome in bar 1 only', () => {
    const xml = scoreXml([note(60, 0, 8)], { bpm: 90, signature: '3/4' }, 1);
    expect(count(xml, '<measure ')).toBeGreaterThan(1);
    expect(count(xml, '<beats>3</beats><beat-type>4</beat-type>')).toBe(1);
    expect(count(xml, '<per-minute>90</per-minute>')).toBe(1);
    expect(xml).toContain('<sound tempo="90"/>');
    expect(xml.indexOf('<per-minute>')).toBeLessThan(xml.indexOf('<measure number="2">'));
  });

  it('writes an empty score as one bar with a whole-bar rest on each staff', () => {
    const xml = scoreXml([], FOUR_FOUR, 1);
    expect(count(xml, '<measure ')).toBe(1);
    expect(count(xml, '<rest measure="yes"/>')).toBe(2);
    expect(count(xml, '<duration>16</duration>')).toBe(3);
  });

  it('writes a whole-bar rest on an empty staff only', () => {
    const [{ treble, bass }] = bars(scoreXml([note(60, 0, 4)], FOUR_FOUR, 1));
    expect(treble).not.toContain('<rest measure="yes"/>');
    expect(bass).toContain('<rest measure="yes"/>');
  });

  it('sizes the bar by the time signature', () => {
    const xml = scoreXml([], { bpm: 120, signature: '3/4' }, 1);
    expect(xml).toContain('<rest measure="yes"/><duration>12</duration>');
  });

  it('splits a note across a bar line with a tie', () => {
    const [first, second] = bars(scoreXml([note(60, 2, 6)], FOUR_FOUR, 1));
    expect(first.treble).toContain('<tie type="start"/>');
    expect(first.treble).not.toContain('<tie type="stop"/>');
    expect(first.treble).toContain('<tied type="start"/>');
    expect(second.treble).toContain('<tie type="stop"/>');
    expect(second.treble).not.toContain('<tie type="start"/>');
    expect(second.treble).toContain('<tied type="stop"/>');
  });

  it('writes no ties for a note inside a bar', () => {
    expect(scoreXml([note(60, 0, 2)], FOUR_FOUR, 1)).not.toContain('<tie');
  });

  it('marks the second note of a chord with <chord/>, low to high', () => {
    const xml = scoreXml([note(64, 0, 1), note(60, 0, 1)], FOUR_FOUR, 1);
    expect(count(xml, '<chord/>')).toBe(1);
    expect(xml).toContain('<chord/><pitch><step>E</step><octave>4</octave>');
    expect(xml).not.toContain('<chord/><pitch><step>C</step>');
  });

  describe('snapping to the grid', () => {
    it('snaps a start to the nearest step', () => {
      const [{ treble }] = bars(scoreXml([note(60, 0.1, 1.1)], FOUR_FOUR, 1));
      expect(treble.startsWith('<note><pitch><step>C</step><octave>4</octave></pitch><duration>4</duration>')).toBe(true);
    });

    it('lets a note last at least one sixteenth on a sixteenth grid', () => {
      const [{ treble }] = bars(scoreXml([note(60, 0, 0.01)], FOUR_FOUR, 1));
      expect(treble).toContain('<duration>1</duration>');
      expect(treble).toContain('<type>16th</type>');
    });

    it('lets a note last at least one grid step on a coarser grid', () => {
      const [{ treble }] = bars(scoreXml([note(60, 0.1, 0.2)], FOUR_FOUR, 4));
      expect(treble.startsWith('<note><pitch><step>C</step><octave>4</octave></pitch><duration>4</duration>')).toBe(true);
      expect(treble).toContain('<type>quarter</type>');
    });

    it('ends the earlier note at the restrike instead of overlapping or tying it', () => {
      const [{ treble }] = bars(scoreXml([note(60, 0, 2), note(60, 0.9, 3)], FOUR_FOUR, 4));
      expect(count(treble, '<pitch>')).toBe(2);
      expect(treble).not.toContain('<tie');
      expect(treble).toContain('<duration>4</duration><voice>1</voice><type>quarter</type>');
      expect(treble).toContain('<duration>8</duration><voice>1</voice><type>half</type>');
    });
  });

  describe('accidentals', () => {
    it('writes a sharp once per bar and a natural after it', () => {
      const [{ treble }] = bars(scoreXml([note(61, 0, 1), note(61, 1, 2), note(60, 2, 3)], FOUR_FOUR, 1));
      expect(count(treble, '<accidental>sharp</accidental>')).toBe(1);
      expect(count(treble, '<accidental>natural</accidental>')).toBe(1);
      expect(treble.indexOf('<accidental>sharp</accidental>')).toBeLessThan(treble.indexOf('<accidental>natural</accidental>'));
      expect(count(treble, '<alter>1</alter>')).toBe(2);
    });

    it('writes no accidental for a natural note', () => {
      expect(scoreXml([note(60, 0, 1)], FOUR_FOUR, 1)).not.toContain('<accidental>');
    });

    it('writes the sharp again in the next bar', () => {
      const [first, second] = bars(scoreXml([note(61, 0, 1), note(61, 4, 5)], FOUR_FOUR, 1));
      expect(count(first.treble, '<accidental>sharp</accidental>')).toBe(1);
      expect(count(second.treble, '<accidental>sharp</accidental>')).toBe(1);
    });
  });

  describe('beams', () => {
    it('beams consecutive eighths in one beat', () => {
      const [{ treble }] = bars(scoreXml([note(60, 0, 0.5), note(62, 0.5, 1)], FOUR_FOUR, 2));
      expect(count(treble, '<beam number="1">begin</beam>')).toBe(1);
      expect(count(treble, '<beam number="1">end</beam>')).toBe(1);
      expect(treble.indexOf('>begin<')).toBeLessThan(treble.indexOf('>end<'));
    });

    it('does not beam eighths in different beats', () => {
      const [{ treble }] = bars(scoreXml([note(60, 0, 0.5), note(62, 1, 1.5)], FOUR_FOUR, 2));
      expect(treble).not.toContain('<beam');
    });

    it('does not beam quarters', () => {
      const [{ treble }] = bars(scoreXml([note(60, 0, 1), note(62, 1, 2)], FOUR_FOUR, 1));
      expect(treble).not.toContain('<beam');
    });
  });
});
