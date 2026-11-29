import type { Key } from './key.ts';

/** The key signature of a score's first measure: no `<mode>` means major, no `<key>` means C major. */
export function keyFromMusicXml(xml: string): Key {
  const key = /<key\b[^>]*>[\s\S]*?<fifths>\s*(-?\d+)\s*<\/fifths>([\s\S]*?)<\/key>/.exec(xml.split('</measure>')[0]);
  if (!key) return { fifths: 0, mode: 'major' };
  return { fifths: Number(key[1]), mode: /<mode>\s*minor\s*<\/mode>/.test(key[2]) ? 'minor' : 'major' };
}

const escapeXml = (text: string) =>
  text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** Sets the title Verovio prints. An empty title leaves the score as it is. */
export function withTitle(xml: string, title: string): string {
  if (!title) return xml;
  const text = escapeXml(title);
  const titled = (tag: string, attributes = '') => `<${tag}${attributes}>${text}</${tag}>`;
  // functions as the replacements, so "$&" in a title is not a pattern
  const retitled = xml.replace(
    /<(work-title|movement-title)((?:\s[^>]*?)?)(?:\/>|>[\s\S]*?<\/\1>)/g,
    (_, tag: string, attributes: string) => titled(tag, attributes.trimEnd()),
  );
  if (/<work-title[\s>/]/.test(xml)) return retitled;
  const workTitle = titled('work-title');
  const emptyWork = retitled.replace(/<work(\s[^>]*?)?\/>/, (_, attributes = '') => `<work${attributes}>${workTitle}</work>`);
  if (emptyWork !== retitled) return emptyWork;
  const openedWork = retitled.replace(/<work(?:\s[^>]*)?>/, (open) => `${open}${workTitle}`);
  if (openedWork !== retitled) return openedWork;
  return retitled.replace(/<score-partwise\b[^>]*>/, (open) => `${open}<work>${workTitle}</work>`);
}

export type Clef = 'treble' | 'bass';

export interface Part {
  id: string;
  name: string;
  /** the clef each staff starts in; 'other' is any clef but a plain treble or bass */
  clefs: (Clef | 'other')[];
}

const CLEF_XML: Record<Clef, string> = {
  treble: '<sign>G</sign><line>2</line>',
  bass: '<sign>F</sign><line>4</line>',
};
const SCORE_PART = /<score-part\s[^>]*?\bid="([^"]*)"[^>]*>[\s\S]*?<\/score-part>\s*/g;
const PART = /<part\s[^>]*?\bid="([^"]*)"[^>]*>[\s\S]*?<\/part>\s*/g;
const CLEF = /<clef\b([^>]*)>([\s\S]*?)<\/clef>\s*/g;

const unescapeXml = (text: string) =>
  text.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');

/** The staff a `<clef>` belongs to, from 0; a clef without a number is the first staff's. */
const staffOfClef = (attributes: string) => Number(/\bnumber="(\d+)"/.exec(attributes)?.[1] ?? 1) - 1;

function clefKind(clef: string): Clef | 'other' {
  if (clef.includes('<clef-octave-change')) return 'other';
  const compact = clef.replace(/\s/g, '');
  return (Object.keys(CLEF_XML) as Clef[]).find((kind) => compact === CLEF_XML[kind]) ?? 'other';
}

/** The parts of a score in order, each with the clefs its staves start in. A staff with no clef is in treble. */
export function partsOf(xml: string): Part[] {
  const bodies = new Map([...xml.matchAll(PART)].map((part) => [part[1], part[0]]));
  return [...xml.matchAll(SCORE_PART)].map((scorePart, index) => {
    const body = bodies.get(scorePart[1]) ?? '';
    const clefs: Part['clefs'] = Array.from({ length: Number(/<staves>\s*(\d+)/.exec(body)?.[1] ?? 1) }, () => 'treble');
    // backwards, so each staff ends up with its first clef
    for (const clef of [...body.matchAll(CLEF)].reverse()) clefs[staffOfClef(clef[1])] = clefKind(clef[2]);
    const name = unescapeXml(/<part-name\b[^>]*>([^<]*)</.exec(scorePart[0])?.[1] ?? '').trim();
    return { id: scorePart[1], name: name || `Part ${index + 1}`, clefs };
  });
}

/** The score with only the parts whose ids are given. */
export function withParts(xml: string, ids: ReadonlySet<string>): string {
  const kept = (element: string, id: string) => (ids.has(id) ? element : '');
  return xml.replace(SCORE_PART, kept).replace(PART, kept);
}

/**
 * The score with staves written in another clef: `clefs[part id][staff]`, staves from 0, undefined to leave a
 * staff alone. The staff's first clef becomes the chosen one and its later clef changes are dropped, so the
 * whole staff is in that clef. The notes keep their pitch. A staff with no `<clef>` at all stays as it is.
 */
export function withClefs(xml: string, clefs: Record<string, (Clef | undefined)[]>): string {
  return xml.replace(PART, (part, id: string) => {
    const chosen = clefs[id] ?? [];
    if (!chosen.some(Boolean)) return part;
    const done = new Set<number>();
    return part
      .replace(CLEF, (clef, attributes: string) => {
        const staff = staffOfClef(attributes);
        const kind = chosen[staff];
        if (!kind) return clef;
        if (done.has(staff)) return '';
        done.add(staff);
        return `<clef${attributes}>${CLEF_XML[kind]}</clef>`;
      })
      .replace(/<attributes>\s*<\/attributes>\s*/g, '');
  });
}
