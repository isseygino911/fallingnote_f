import { describe, expect, it } from 'vitest';
import type { TimeSignature } from './loops.ts';
import { gridSixteenths, noteLengths, pieceStart, scoreXml, spell, targetOf, writtenName } from './notation.ts';
import type { SheetNote } from './sheet.ts';

function note(id: string, pitch: number, start: number, length: number, flat?: true): SheetNote {
  return flat ? { id, pitch, start, length, flat } : { id, pitch, start, length };
}

function xmlOf(notes: SheetNote[], signature: TimeSignature = '4/4', bpm = 90, minBars?: number): string {
  return scoreXml({ bpm, signature, notes }, minBars);
}

/** The `<note>` element with this id. */
function elementOf(xml: string, id: string): string {
  const open = xml.indexOf(`<note id="${id}">`);
  expect(open, `no element ${id}`).toBeGreaterThanOrEqual(0);
  return xml.slice(open, xml.indexOf('</note>', open) + '</note>'.length);
}

const count = (xml: string, part: string) => xml.split(part).length - 1;

describe('spell and writtenName', () => {
  it('writes a black key as the sharp of the white key below', () => {
    expect(spell(61)).toEqual({ step: 'C', alter: 1, octave: 4 });
  });

  it('writes a black key as the flat of the white key above when flat', () => {
    expect(spell(61, true)).toEqual({ step: 'D', alter: -1, octave: 4 });
    expect(spell(70, true)).toEqual({ step: 'B', alter: -1, octave: 4 });
  });

  it('leaves white keys unaltered', () => {
    expect(spell(60)).toEqual({ step: 'C', alter: 0, octave: 4 });
    expect(spell(71, true)).toEqual({ step: 'B', alter: 0, octave: 4 });
  });

  it('names keys as written', () => {
    expect(writtenName(60)).toBe('C4');
    expect(writtenName(54)).toBe('F♯3');
    expect(writtenName(46, true)).toBe('B♭2');
  });
});

describe('gridSixteenths', () => {
  it.each([
    ['Off', 1],
    ['1/16', 1],
    ['1/8', 2],
    ['1/4', 4],
  ] as const)('is %s → %i sixteenths', (quantize, sixteenths) => {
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
  ])('writes %i + %i in a beat of %i as %j', (at, length, beat, expected) => {
    expect(noteLengths(at, length, beat)).toEqual(expected);
  });
});

describe('targetOf and pieceStart', () => {
  it('reads a note id back to its note', () => {
    expect(targetOf('n3.16')).toEqual({ kind: 'note', id: 'n3' });
  });

  it('reads a rest id back to its staff, start and length', () => {
    expect(targetOf('r.2.8.4')).toEqual({ kind: 'rest', staff: 2, start: 8, length: 4 });
  });

  it('knows no other ids', () => {
    expect(targetOf('h0.4')).toBeNull();
    expect(targetOf('junk')).toBeNull();
    expect(targetOf('')).toBeNull();
  });

  it('reads where a piece starts from its id', () => {
    expect(pieceStart('n12.36')).toBe(36);
  });
});

describe('scoreXml', () => {
  it('writes an empty sheet as one bar with a measure rest on each staff', () => {
    const xml = xmlOf([]);
    expect(count(xml, '<measure ')).toBe(1);
    expect(elementOf(xml, 'r.1.0.16')).toContain('<rest measure="yes"/>');
    expect(elementOf(xml, 'r.2.0.16')).toContain('<rest measure="yes"/>');
  });

  it('pads the score with empty bars up to the minimum', () => {
    const xml = xmlOf([note('n1', 60, 0, 4)], '4/4', 90, 3);
    expect(count(xml, '<measure ')).toBe(3);
    expect(elementOf(xml, 'r.1.16.16')).toContain('<rest measure="yes"/>');
    expect(elementOf(xml, 'r.2.32.16')).toContain('<rest measure="yes"/>');
  });

  it('does not cut notes off when they run past the minimum bars', () => {
    const xml = xmlOf([note('n1', 60, 16, 20)], '4/4', 90, 1);
    expect(count(xml, '<measure ')).toBe(3);
  });

  it('splits the staves at middle C, with a G clef and an F clef', () => {
    const xml = xmlOf([note('n1', 60, 0, 4), note('n2', 59, 4, 4)]);
    expect(xml).toContain('<clef number="1"><sign>G</sign><line>2</line></clef>');
    expect(xml).toContain('<clef number="2"><sign>F</sign><line>4</line></clef>');
    expect(elementOf(xml, 'n1.0')).toContain('<staff>1</staff>');
    expect(elementOf(xml, 'n2.4')).toContain('<staff>2</staff>');
  });

  it('states the time signature and tempo in the first bar only', () => {
    const xml = xmlOf([note('n1', 60, 0, 20)], '3/4', 120);
    expect(count(xml, '<measure ')).toBe(2);
    expect(count(xml, '<beats>3</beats><beat-type>4</beat-type>')).toBe(1);
    expect(count(xml, '<per-minute>120</per-minute>')).toBe(1);
  });

  it('gives each note piece the id of its note and where the piece starts, and each rest its staff, start and length', () => {
    const xml = xmlOf([note('n1', 60, 4, 4)]);
    expect(elementOf(xml, 'n1.4')).toContain('<step>C</step><octave>4</octave>');
    expect(elementOf(xml, 'r.1.0.4')).toContain('<rest/>');
    expect(elementOf(xml, 'r.1.8.8')).toContain('<rest/>');
    expect(elementOf(xml, 'r.2.0.16')).toContain('<rest measure="yes"/>');
  });

  it('writes a note crossing a bar line as two tied pieces', () => {
    const xml = xmlOf([note('n1', 60, 12, 8)]);
    expect(elementOf(xml, 'n1.12')).toContain('<tie type="start"/>');
    expect(elementOf(xml, 'n1.12')).not.toContain('<tie type="stop"/>');
    expect(elementOf(xml, 'n1.16')).toContain('<tie type="stop"/>');
    expect(elementOf(xml, 'n1.16')).not.toContain('<tie type="start"/>');
  });

  it('marks the second note of a chord with <chord/>', () => {
    const xml = xmlOf([note('n1', 60, 0, 4), note('n2', 64, 0, 4)]);
    expect(elementOf(xml, 'n1.0')).not.toContain('<chord/>');
    expect(elementOf(xml, 'n2.0')).toContain('<chord/>');
  });

  it('writes a flat note as the flat of the key above', () => {
    const element = elementOf(xmlOf([note('n1', 70, 0, 4, true)]), 'n1.0');
    expect(element).toContain('<step>B</step><alter>-1</alter><octave>4</octave>');
    expect(element).toContain('<accidental>flat</accidental>');
  });

  it('writes a sharp once per bar, the natural after it, and the sharp again in the next bar', () => {
    const xml = xmlOf([note('n1', 61, 0, 4), note('n2', 61, 4, 4), note('n3', 60, 8, 4), note('n4', 61, 16, 4)]);
    expect(elementOf(xml, 'n1.0')).toContain('<accidental>sharp</accidental>');
    expect(elementOf(xml, 'n2.4')).not.toContain('<accidental>');
    expect(elementOf(xml, 'n3.8')).toContain('<accidental>natural</accidental>');
    expect(elementOf(xml, 'n4.16')).toContain('<accidental>sharp</accidental>');
  });

  it('beams eighths in one beat from begin to end', () => {
    const xml = xmlOf([note('n1', 60, 0, 2), note('n2', 62, 2, 2)]);
    expect(elementOf(xml, 'n1.0')).toContain('<beam number="1">begin</beam>');
    expect(elementOf(xml, 'n2.2')).toContain('<beam number="1">end</beam>');
  });

  it('beams three eighths of a 6/8 beat as begin, continue, end', () => {
    const xml = xmlOf([note('n1', 60, 0, 2), note('n2', 62, 2, 2), note('n3', 64, 4, 2)], '6/8');
    expect(elementOf(xml, 'n1.0')).toContain('<beam number="1">begin</beam>');
    expect(elementOf(xml, 'n2.2')).toContain('<beam number="1">continue</beam>');
    expect(elementOf(xml, 'n3.4')).toContain('<beam number="1">end</beam>');
  });

  it('does not beam eighths in different beats', () => {
    const xml = xmlOf([note('n1', 60, 2, 2), note('n2', 62, 4, 2)]);
    expect(xml).not.toContain('<beam');
  });

  it('sizes the bars of 3/4 as twelve sixteenths', () => {
    const xml = xmlOf([], '3/4');
    expect(xml).toContain('<backup><duration>12</duration>');
    expect(elementOf(xml, 'r.1.0.12')).toContain('<rest measure="yes"/>');
  });
});
