// Contract from docs/plans/transpose-sheet.md ("src/musicxml.ts"): `./musicxml.ts` exports
// `keyFromMusicXml(xml): Key` and `withTitle(xml, title): string`, both string-based (no DOM, so they run in Node).
// Details pinned here where the plan leaves them open:
// - `keyFromMusicXml` returns the key the piece starts in: the first `<key>` before the first `</measure>`;
//   a key that first appears in a later measure is ignored (C major). With no `</measure>` at all, the whole
//   text counts as the first measure. A `<mode>` other than `minor` is major; whitespace inside the tags is trimmed.
// - `withTitle` escapes `&`, `<`, `>` and `"` in the title and puts it in literally (no `$&`-style replacement).
//   A self-closing `<work-title/>` or `<movement-title/>` gets the title. A `<work>` without a `<work-title>`
//   gets one inside it (its position among the work's children is not pinned) and no second `<work>` appears.
// - An empty title returns the XML unchanged, whether or not it already has a title.
import { describe, expect, it } from 'vitest';
import { keyFromMusicXml, partsOf, withClefs, withParts, withTitle } from './musicxml.ts';

const HEAD = '<?xml version="1.0" encoding="UTF-8"?>\n';
const score = (body: string, open = '<score-partwise version="4.0">') => `${HEAD}${open}${body}</score-partwise>\n`;
const measure = (attributes: string, number = 1) =>
  `<measure number="${number}"><attributes>${attributes}</attributes></measure>`;
const part = (...measures: string[]) => `<part id="P1">${measures.join('')}</part>`;
const count = (text: string, pattern: RegExp) => text.match(pattern)?.length ?? 0;

describe('keyFromMusicXml', () => {
  it('reads the fifths and mode of the key', () => {
    expect(keyFromMusicXml(score(part(measure('<key><fifths>-3</fifths><mode>minor</mode></key>'))))).toEqual({ fifths: -3, mode: 'minor' });
    expect(keyFromMusicXml(score(part(measure('<key><fifths>2</fifths><mode>major</mode></key>'))))).toEqual({ fifths: 2, mode: 'major' });
  });

  it('is major when the key has no mode', () => {
    expect(keyFromMusicXml(score(part(measure('<key><fifths>4</fifths></key>'))))).toEqual({ fifths: 4, mode: 'major' });
  });

  it('is C major when there is no key', () => {
    expect(keyFromMusicXml(score(part(measure('<divisions>1</divisions>'))))).toEqual({ fifths: 0, mode: 'major' });
    expect(keyFromMusicXml('')).toEqual({ fifths: 0, mode: 'major' });
  });

  it('takes the first key of the first measure when there are several', () => {
    const attributes = '<key><fifths>1</fifths></key><key><fifths>-5</fifths><mode>minor</mode></key>';
    expect(keyFromMusicXml(score(part(measure(attributes))))).toEqual({ fifths: 1, mode: 'major' });
  });

  it('ignores a key change in a later measure', () => {
    const xml = score(
      part(measure('<key><fifths>1</fifths></key>'), measure('<key><fifths>-5</fifths><mode>minor</mode></key>', 2)),
    );
    expect(keyFromMusicXml(xml)).toEqual({ fifths: 1, mode: 'major' });
  });

  it('is C major when only a later measure has a key', () => {
    const xml = score(part(measure('<divisions>1</divisions>'), measure('<key><fifths>5</fifths></key>', 2)));
    expect(keyFromMusicXml(xml)).toEqual({ fifths: 0, mode: 'major' });
  });

  it('counts the whole text as the first measure when there is no </measure>', () => {
    expect(keyFromMusicXml('<attributes><key><fifths>-2</fifths></key></attributes>')).toEqual({ fifths: -2, mode: 'major' });
  });

  it('reads a key with attributes and whitespace around its parts', () => {
    const xml = score(part(measure('<key number="1">\n  <fifths>\n 5 </fifths>\n  <mode> minor </mode>\n</key>')));
    expect(keyFromMusicXml(xml)).toEqual({ fifths: 5, mode: 'minor' });
  });
});

describe('withTitle', () => {
  const titled = score('<work><work-title>Old</work-title></work><part-list/>');

  it('replaces the text of an existing work title', () => {
    expect(withTitle(titled, 'New')).toBe(score('<work><work-title>New</work-title></work><part-list/>'));
  });

  it('replaces the movement title too, when there is one', () => {
    const xml = score('<work><work-title>Old</work-title></work><movement-title>Older</movement-title>');
    expect(withTitle(xml, 'New')).toBe(score('<work><work-title>New</work-title></work><movement-title>New</movement-title>'));
  });

  it('fills a self-closing work title and movement title', () => {
    expect(withTitle(score('<work><work-title/></work><part-list/>'), 'T')).toBe(
      score('<work><work-title>T</work-title></work><part-list/>'),
    );
    expect(withTitle(score('<work><work-title>Old</work-title></work><movement-title/>'), 'T')).toBe(
      score('<work><work-title>T</work-title></work><movement-title>T</movement-title>'),
    );
    expect(withTitle(score('<work><work-title /></work>'), 'T')).toBe(score('<work><work-title>T</work-title></work>'));
  });

  it('inserts a work right after the opening score-partwise tag when there is no title', () => {
    expect(withTitle(score('<part-list/>'), 'New')).toBe(score('<work><work-title>New</work-title></work><part-list/>'));
  });

  it('puts the title inside an existing work that has none, without a second work', () => {
    const result = withTitle(score('<work><work-number>Op. 1</work-number></work><part-list/>'), 'T');

    expect(count(result, /<work>/g)).toBe(1);
    expect(count(result, /<work-title>/g)).toBe(1);
    expect(result).toMatch(/<work>[\s\S]*<work-title>T<\/work-title>[\s\S]*<\/work>/);
    expect(result).toContain('<work-number>Op. 1</work-number>');
  });

  it('inserts after an opening tag that has several attributes', () => {
    const open = '<score-partwise version="3.1" xmlns:x="urn:x">';
    expect(withTitle(score('<part-list/>', open), 'New')).toBe(score('<work><work-title>New</work-title></work><part-list/>', open));
  });

  it('escapes & < > and " in the title', () => {
    const escaped = '&amp; &lt;b&gt; &quot;q&quot;';
    expect(withTitle(titled, '& <b> "q"')).toContain(`<work-title>${escaped}</work-title>`);
    expect(withTitle(score('<part-list/>'), '& <b> "q"')).toContain(`<work-title>${escaped}</work-title>`);
  });

  it('puts the title in literally, even when it looks like a replacement pattern', () => {
    expect(withTitle(titled, "$& $1 $'")).toContain("<work-title>$&amp; $1 $'</work-title>");
  });

  it('changes nothing for an empty title', () => {
    expect(withTitle(titled, '')).toBe(titled);
    const untitled = score('<part-list/>');
    expect(withTitle(untitled, '')).toBe(untitled);
  });
});

describe('parts and clefs', () => {
  const clef = (sign: string, line: number, number?: number) =>
    `<clef${number ? ` number="${number}"` : ''}>\n<sign>${sign}</sign>\n<line>${line}</line>\n</clef>`;
  const score = [
    '<score-partwise><part-list>',
    '<score-part id="P1"><part-name>Voice &amp; more</part-name></score-part>',
    '<score-part id="P2"><part-name></part-name></score-part>',
    '</part-list>',
    `<part id="P1"><measure number="1"><attributes>${clef('F', 4)}</attributes><note/></measure>`,
    `<measure number="2"><attributes>${clef('G', 2)}</attributes><note/></measure></part>`,
    `<part id="P2"><measure number="1"><attributes><staves>2</staves>${clef('G', 2, 1)}${clef('C', 3, 2)}</attributes></measure></part>`,
    '</score-partwise>',
  ].join('\n');

  it('lists the parts with the clef each staff starts in', () => {
    expect(partsOf(score)).toEqual([
      { id: 'P1', name: 'Voice & more', clefs: ['bass'] },
      { id: 'P2', name: 'Part 2', clefs: ['treble', 'other'] },
    ]);
  });

  it('treats an octave clef as another clef and a missing clef as treble', () => {
    const xml = score
      .replace('<line>4</line>', '<line>4</line><clef-octave-change>-1</clef-octave-change>')
      .replace(clef('C', 3, 2), '');
    expect(partsOf(xml).map((part) => part.clefs)).toEqual([['other'], ['treble', 'treble']]);
  });

  it('keeps only the chosen parts', () => {
    const voice = withParts(score, new Set(['P1']));
    expect(partsOf(voice).map((part) => part.id)).toEqual(['P1']);
    expect(voice).not.toContain('id="P2"');
    expect(withParts(score, new Set(['P1', 'P2']))).toBe(score);
  });

  it('moves a whole staff to the chosen clef and drops its later clef changes', () => {
    const moved = withClefs(score, { P1: ['treble'] });
    expect(partsOf(moved)[0].clefs).toEqual(['treble']);
    expect(moved.match(/<clef/g)).toHaveLength(3);
    expect(moved).not.toContain('<attributes></attributes>');
    expect(moved).toContain('<measure number="2"><note/>');
  });

  it('changes one staff of a part and leaves the rest alone', () => {
    const moved = withClefs(score, { P2: [undefined, 'bass'] });
    expect(partsOf(moved).map((part) => part.clefs)).toEqual([['bass'], ['treble', 'bass']]);
    expect(moved).toContain('<clef number="2"><sign>F</sign>');
    expect(withClefs(score, {})).toBe(score);
  });
});
