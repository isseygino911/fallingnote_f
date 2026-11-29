// Contract from backend/docs/plans/sheet-list.md ("transpose/arrange.ts"): `initialSettings(musicXml, title)` and
// `arrange(musicXml, settings) → { source, interval, fileTitle }`, where source is the MusicXML with only the shown
// parts, the chosen clefs and the title, and interval is the one that takes the written key to `settings.to`.
// When `settings.from` (the key the user says the sheet was read in) is set, the interval starts from it instead
// of the key found in the MusicXML.
// fileTitle is only pinned as non-empty and derived from the title.
import { describe, expect, it } from 'vitest';
import { arrange, initialSettings } from './arrange.ts';
import type { TransposeSettings } from './arrange.ts';
import type { Key } from './key.ts';
import { partsOf, withClefs, withParts, withTitle } from './musicxml.ts';

// The score is written in C minor (3 flats); D minor is a major second above it.
const D_MINOR: Key = { fifths: -1, mode: 'minor' };
const E_MINOR: Key = { fifths: 1, mode: 'minor' };
const D_MAJOR: Key = { fifths: 2, mode: 'major' };

const part = (id: string) =>
  `<part id="${id}"><measure number="1"><attributes><key><fifths>-3</fifths><mode>minor</mode></key><clef><sign>G</sign><line>2</line></clef></attributes><note/></measure></part>`;
const SCORE = [
  '<?xml version="1.0" encoding="UTF-8"?>',
  '<score-partwise version="4.0"><work><work-title>Old</work-title></work><part-list>',
  '<score-part id="P1"><part-name>Voice</part-name></score-part>',
  '<score-part id="P2"><part-name>Piano</part-name></score-part>',
  `</part-list>${part('P1')}${part('P2')}</score-partwise>`,
].join('\n');

const settings = (changes: Partial<TransposeSettings> = {}): TransposeSettings => ({
  ...initialSettings(SCORE, 'My title'),
  ...changes,
});

describe('initialSettings', () => {
  it('starts in the key the MusicXML is written in, with every part shown and nothing moved', () => {
    expect(initialSettings(SCORE, 'My title')).toEqual({
      title: 'My title',
      to: { fifths: -3, mode: 'minor' },
      direction: 'nearest',
      octaves: 0,
      shown: ['P1', 'P2'],
      clefs: {},
    });
  });

  it('lists the part ids in the order partsOf gives them', () => {
    expect(initialSettings(SCORE, 'T').shown).toEqual(partsOf(SCORE).map((p) => p.id));
  });
});

describe('arrange', () => {
  it('keeps the key for the initial settings: the unison interval', () => {
    expect(arrange(SCORE, initialSettings(SCORE, 'My title')).interval).toBe('P1');
  });

  it('gives the interval from the written key to the chosen one', () => {
    expect(arrange(SCORE, settings({ to: D_MINOR })).interval).toBe('M2');
    expect(arrange(SCORE, settings({ to: D_MAJOR })).interval).not.toBe('P1');
  });

  it('measures the interval from settings.from instead of the written key when it is set', () => {
    // from D minor to E minor is a major second; from the written C minor it would be a major third
    expect(arrange(SCORE, settings({ from: D_MINOR, to: E_MINOR })).interval).toBe('M2');
    expect(arrange(SCORE, settings({ to: E_MINOR })).interval).toBe('M3');
  });

  it('follows the direction and the octaves', () => {
    expect(arrange(SCORE, settings({ to: D_MINOR, direction: 'down' })).interval).toBe('-m7');
    expect(arrange(SCORE, settings({ octaves: 1 })).interval).toBe('P8');
    expect(arrange(SCORE, settings({ octaves: -1 })).interval).toBe('-P8');
  });

  it('measures the interval from the written key even when only some parts are shown', () => {
    expect(arrange(SCORE, settings({ shown: ['P1'], to: D_MINOR })).interval).toBe('M2');
  });

  it('drops the parts that are not shown', () => {
    const { source } = arrange(SCORE, settings({ shown: ['P2'] }));

    expect(partsOf(source).map((p) => p.id)).toEqual(['P2']);
    expect(source).not.toContain('id="P1"');
  });

  it('applies the title', () => {
    const { source } = arrange(SCORE, settings({ title: 'Renamed' }));

    expect(source).toContain('<work-title>Renamed</work-title>');
    expect(source).not.toContain('<work-title>Old</work-title>');
  });

  it('applies the chosen clefs', () => {
    const { source } = arrange(SCORE, settings({ clefs: { P1: ['bass'] } }));

    expect(partsOf(source).find((p) => p.id === 'P1')?.clefs).toEqual(['bass']);
    expect(partsOf(source).find((p) => p.id === 'P2')?.clefs).toEqual(['treble']);
  });

  it('builds the source from parts, then clefs, then title', () => {
    const chosen = settings({ title: 'Mixed', shown: ['P1'], clefs: { P1: ['bass'] } });

    expect(arrange(SCORE, chosen).source).toBe(withTitle(withClefs(withParts(SCORE, new Set(['P1'])), { P1: ['bass'] }), 'Mixed'));
  });

  it('has a non-empty file title that comes from the title', () => {
    const { fileTitle } = arrange(SCORE, settings({ title: 'Clair de Lune' }));

    expect(fileTitle).not.toBe('');
    expect(fileTitle).toContain('Clair de Lune');
  });
});
