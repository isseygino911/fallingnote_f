import type { Quantize } from './loops.ts';
import type { Sheet, SheetNote } from './sheet.ts';
import { barLength, beatLength, isBlack, noteEnd, staffOf } from './sheet.ts';

/** Sixteenths per quarter: the sheet's step, and MusicXML's `divisions`. */
const DIVISIONS = 4;

/** Note values the score writes, in sixteenths, longest first. */
const VALUES: { length: number; type: string; dot: boolean }[] = [
  { length: 16, type: 'whole', dot: false },
  { length: 12, type: 'half', dot: true },
  { length: 8, type: 'half', dot: false },
  { length: 6, type: 'quarter', dot: true },
  { length: 4, type: 'quarter', dot: false },
  { length: 3, type: 'eighth', dot: true },
  { length: 2, type: 'eighth', dot: false },
  { length: 1, type: '16th', dot: false },
];

/** The letter of each white key, by pitch class. */
const LETTERS: Record<number, string> = { 0: 'C', 2: 'D', 4: 'E', 5: 'F', 7: 'G', 9: 'A', 11: 'B' };

/** How a key is written: a black key as the sharp of the white key below, or with `flat` the flat of the one above. */
export function spell(pitch: number, flat = false): { step: string; alter: number; octave: number } {
  const written = isBlack(pitch) ? (flat ? pitch + 1 : pitch - 1) : pitch;
  return { step: LETTERS[written % 12], alter: pitch - written, octave: Math.floor(written / 12) - 1 };
}

/** A key's name as written, such as C4, F♯3 or B♭2. */
export function writtenName(pitch: number, flat = false): string {
  const { step, alter, octave } = spell(pitch, flat);
  return `${step}${alter > 0 ? '♯' : alter < 0 ? '♭' : ''}${octave}`;
}

/** The grid live notes snap to, in sixteenths: the loop quantize, or sixteenths when that is off. */
export function gridSixteenths(quantize: Quantize): number {
  return quantize === 'Off' ? 1 : 16 / Number(quantize.slice(2));
}

/** The id of a written piece of a note: its note's id and where the piece starts. */
const pieceId = (id: string, at: number) => `${id}.${at}`;
/** Where a written piece starts, read from its id. */
export const pieceStart = (elementId: string) => Number(elementId.slice(elementId.lastIndexOf('.') + 1));
/** The id of a written rest: its staff, start and length. */
const restId = (staff: number, at: number, length: number) => `r.${staff}.${at}.${length}`;

/** What a click on the score landed on, read back from the id Verovio kept. */
export type ScoreTarget =
  | { kind: 'note'; id: string }
  | { kind: 'rest'; staff: 1 | 2; start: number; length: number };

export function targetOf(elementId: string): ScoreTarget | null {
  const rest = /^r\.([12])\.(\d+)\.(\d+)$/.exec(elementId);
  if (rest) return { kind: 'rest', staff: Number(rest[1]) as 1 | 2, start: Number(rest[2]), length: Number(rest[3]) };
  const note = /^(n\d+)\.\d+$/.exec(elementId);
  return note ? { kind: 'note', id: note[1] } : null;
}

/** Splits `length` sixteenths from `at` into written values: cut at the next beat when off it, then longest first. */
export function noteLengths(at: number, length: number, beat: number): number[] {
  const lengths: number[] = [];
  let left = length;
  const off = at % beat;
  if (off && left > beat - off) {
    lengths.push(...noteLengths(at, beat - off, beat));
    left -= beat - off;
  }
  while (left > 0) {
    const value = VALUES.find((v) => v.length <= left)!.length;
    lengths.push(value);
    left -= value;
  }
  return lengths;
}

interface Piece {
  /** sixteenths from the start of the sheet */
  at: number;
  length: number;
  /** low to high; empty for a rest */
  notes: SheetNote[];
  /** notes carried on from the piece before */
  tiedFrom: Set<SheetNote>;
  /** notes carried on into the piece after */
  tiedTo: Set<SheetNote>;
}

/** One staff's bar as pieces: each stretch where the same keys sound, written out in note values. */
function barPieces(notes: SheetNote[], barStart: number, bar: number, beat: number): Piece[] {
  const barEnd = barStart + bar;
  const inBar = notes.filter((n) => n.start < barEnd && noteEnd(n) > barStart);
  const cuts = new Set([barStart, barEnd]);
  for (const n of inBar) {
    cuts.add(Math.max(n.start, barStart));
    cuts.add(Math.min(noteEnd(n), barEnd));
  }
  const sorted = [...cuts].sort((a, b) => a - b);
  // stretches of equal sound; neighbouring rests are one stretch
  const stretches: { from: number; to: number; sounding: SheetNote[] }[] = [];
  for (let i = 0; i + 1 < sorted.length; i++) {
    const [from, to] = [sorted[i], sorted[i + 1]];
    const sounding = inBar.filter((n) => n.start <= from && noteEnd(n) >= to).sort((a, b) => a.pitch - b.pitch);
    const last = stretches[stretches.length - 1];
    if (!sounding.length && last && !last.sounding.length) last.to = to;
    else stretches.push({ from, to, sounding });
  }
  const pieces: Piece[] = [];
  for (const { from, to, sounding } of stretches) {
    let at = from;
    const lengths = noteLengths(from - barStart, to - from, beat);
    lengths.forEach((length, i) => {
      const first = i === 0;
      const last = i === lengths.length - 1;
      pieces.push({
        at,
        length,
        notes: sounding,
        tiedFrom: new Set(sounding.filter((n) => !first || n.start < from)),
        tiedTo: new Set(sounding.filter((n) => !last || noteEnd(n) > to)),
      });
      at += length;
    });
  }
  return pieces;
}

/** The MusicXML of one staff's bar; the voice number is the staff number. */
function barXml(pieces: Piece[], staff: 1 | 2, bar: number, beat: number): string {
  // the alteration in force on each line of the staff, as accidentals last until the bar line
  const inForce = new Map<string, number>();
  // eighths and shorter in one beat are beamed together; a rest or a beat breaks the group
  const beatOf = (p: Piece) => Math.floor((p.at % bar) / beat);
  const groupable = (q: Piece | undefined, p: Piece) => !!q && q.notes.length > 0 && q.length < DIVISIONS && beatOf(q) === beatOf(p);
  const beams = pieces.map((p, i) => {
    if (!groupable(p, p)) return '';
    const before = groupable(pieces[i - 1], p);
    const after = groupable(pieces[i + 1], p);
    return before && after ? 'continue' : before ? 'end' : after ? 'begin' : '';
  });
  return pieces
    .map((piece, i) => {
      const value = VALUES.find((v) => v.length === piece.length)!;
      const type = `<type>${value.type}</type>${value.dot ? '<dot/>' : ''}`;
      if (!piece.notes.length) {
        const whole = piece.length === bar;
        return `<note id="${restId(staff, piece.at, piece.length)}"><rest${whole ? ' measure="yes"' : ''}/><duration>${piece.length}</duration><voice>${staff}</voice>${
          whole ? '' : type
        }<staff>${staff}</staff></note>`;
      }
      return piece.notes
        .map((note, k) => {
          const { step, alter, octave } = spell(note.pitch, note.flat);
          const line = `${step}${octave}`;
          const from = piece.tiedFrom.has(note);
          const to = piece.tiedTo.has(note);
          let accidental = '';
          if (!from && (inForce.get(line) ?? 0) !== alter) {
            accidental = `<accidental>${alter > 0 ? 'sharp' : alter < 0 ? 'flat' : 'natural'}</accidental>`;
          }
          inForce.set(line, alter);
          const ties = (from ? '<tie type="stop"/>' : '') + (to ? '<tie type="start"/>' : '');
          const tied = (from ? '<tied type="stop"/>' : '') + (to ? '<tied type="start"/>' : '');
          return (
            `<note id="${pieceId(note.id, piece.at)}">${k ? '<chord/>' : ''}<pitch><step>${step}</step>${alter ? `<alter>${alter}</alter>` : ''}<octave>${octave}</octave></pitch>` +
            `<duration>${piece.length}</duration>${ties}<voice>${staff}</voice>${type}${accidental}` +
            `<staff>${staff}</staff>${!k && beams[i] ? `<beam number="1">${beams[i]}</beam>` : ''}${tied ? `<notations>${tied}</notations>` : ''}</note>`
          );
        })
        .join('');
    })
    .join('');
}

/**
 * Writes `sheet` as a piano score in MusicXML: a grand staff split at middle C, in C. Every note
 * and rest carries an id that `targetOf` reads back. It has at least `minBars` bars.
 */
export function scoreXml(sheet: Sheet, minBars = 1): string {
  const [beats, unit] = sheet.signature.split('/').map(Number);
  const bar = barLength(sheet.signature);
  const beat = beatLength(sheet.signature);
  const bars = Math.max(minBars, Math.ceil(Math.max(0, ...sheet.notes.map(noteEnd)) / bar));
  const staves = [1, 2] as const;

  const measures = Array.from({ length: bars }, (_, index) => {
    const attributes =
      index === 0
        ? `<attributes><divisions>${DIVISIONS}</divisions><key><fifths>0</fifths></key><time><beats>${beats}</beats><beat-type>${unit}</beat-type></time>` +
          `<staves>2</staves><clef number="1"><sign>G</sign><line>2</line></clef><clef number="2"><sign>F</sign><line>4</line></clef></attributes>` +
          `<direction placement="above"><direction-type><metronome><beat-unit>quarter</beat-unit><per-minute>${sheet.bpm}</per-minute></metronome></direction-type><sound tempo="${sheet.bpm}"/></direction>`
        : '';
    const [treble, bass] = staves.map((staff) =>
      barXml(barPieces(sheet.notes.filter((n) => staffOf(n.pitch) === staff), index * bar, bar, beat), staff, bar, beat),
    );
    return `<measure number="${index + 1}">${attributes}${treble}<backup><duration>${bar}</duration></backup>${bass}</measure>`;
  });

  return (
    '<?xml version="1.0" encoding="UTF-8"?><score-partwise version="3.1">' +
    '<part-list><score-part id="P1"><part-name/></score-part></part-list>' +
    `<part id="P1">${measures.join('')}</part></score-partwise>`
  );
}
