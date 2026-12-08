import type { Quantize, TimeSignature } from './loops.ts';

/** Sixteenths per quarter: the score's smallest step, and MusicXML's `divisions`. */
const DIVISIONS = 4;
const MIDDLE_C = 60;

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

/** Pitch classes spelt with sharps, as the score is in C. */
const SPELLING: [step: string, alter: number][] = [
  ['C', 0], ['C', 1], ['D', 0], ['D', 1], ['E', 0], ['F', 0],
  ['F', 1], ['G', 0], ['G', 1], ['A', 0], ['A', 1], ['B', 0],
];

/** A note in quarters from the downbeat of bar 1. */
export interface ScoreNote {
  pitch: number;
  start: number;
  end: number;
}

/** What the score is written in; taken when its first note is played. */
export interface ScoreTime {
  bpm: number;
  signature: TimeSignature;
}

/** The grid notes snap to, in sixteenths: the loop quantize, or sixteenths when that is off. */
export function gridSixteenths(quantize: Quantize): number {
  return quantize === 'Off' ? 1 : 16 / Number(quantize.slice(2));
}

/**
 * The notes played live, kept to be written out as a score. Times are in seconds on one clock of
 * the caller's choosing. The first note sets the tempo and meter, and the bar line it falls in.
 */
export class LiveScore {
  private played: { pitch: number; start: number; end: number | null }[] = [];
  private origin = 0;
  time: ScoreTime | null = null;

  /**
   * A key went down at `time`. `intoBar` is how many seconds after a bar line it is, when a
   * beat is running; with none the first note is the downbeat of bar 1.
   */
  press(pitch: number, time: number, now: ScoreTime, intoBar = 0) {
    if (!this.time) {
      this.time = now;
      this.origin = time - intoBar;
    }
    this.release(pitch, time);
    this.played.push({ pitch, start: time, end: null });
  }

  release(pitch: number, time: number) {
    for (const note of this.played) if (note.pitch === pitch && note.end === null) note.end = time;
  }

  clear() {
    this.played = [];
    this.time = null;
  }

  get empty() {
    return !this.played.length;
  }

  /** The notes in quarters, a sounding one lasting until `now`. */
  notes(now: number): ScoreNote[] {
    const perSecond = (this.time?.bpm ?? 60) / 60;
    const quarters = (t: number) => (t - this.origin) * perSecond;
    return this.played.map((n) => ({ pitch: n.pitch, start: quarters(n.start), end: quarters(n.end ?? now) }));
  }
}

interface Piece {
  /** sixteenths from the start of its bar */
  at: number;
  length: number;
  /** empty for a rest */
  pitches: number[];
  /** pitches carried on from the piece before */
  tiedFrom: Set<number>;
  /** pitches carried on into the piece after */
  tiedTo: Set<number>;
}

/** Splits `length` sixteenths from `at` into written values: cut at the next beat when off it, then longest first. */
export function noteLengths(at: number, length: number, beat: number): number[] {
  const lengths: number[] = [];
  let left = length;
  let pos = at;
  if (pos % beat && left > beat - (pos % beat)) {
    lengths.push(...noteLengths(pos, beat - (pos % beat), beat));
    left -= beat - (pos % beat);
    pos += beat - (pos % beat);
  }
  while (left > 0) {
    const value = VALUES.find((v) => v.length <= left)!.length;
    lengths.push(value);
    left -= value;
    pos += value;
  }
  return lengths;
}

/** One staff's bar as pieces: each stretch where the same keys sound, written out in note values. */
function barPieces(notes: { pitch: number; start: number; end: number }[], barStart: number, barLength: number, beat: number): Piece[] {
  const barEnd = barStart + barLength;
  const inBar = notes.filter((n) => n.start < barEnd && n.end > barStart);
  const cuts = new Set([barStart, barEnd]);
  for (const n of inBar) {
    cuts.add(Math.max(n.start, barStart));
    cuts.add(Math.min(n.end, barEnd));
  }
  const sorted = [...cuts].sort((a, b) => a - b);
  // stretches of equal sound; neighbouring rests are one stretch
  const stretches: { from: number; to: number; sounding: typeof inBar }[] = [];
  for (let i = 0; i + 1 < sorted.length; i++) {
    const [from, to] = [sorted[i], sorted[i + 1]];
    const sounding = inBar.filter((n) => n.start <= from && n.end >= to);
    const last = stretches[stretches.length - 1];
    if (!sounding.length && last && !last.sounding.length) last.to = to;
    else stretches.push({ from, to, sounding });
  }
  const pieces: Piece[] = [];
  for (const { from, to, sounding } of stretches) {
    const pitches = [...new Set(sounding.map((n) => n.pitch))].sort((a, b) => a - b);
    let at = from - barStart;
    const lengths = noteLengths(at, to - from, beat);
    lengths.forEach((length, i) => {
      const first = i === 0;
      const last = i === lengths.length - 1;
      pieces.push({
        at,
        length,
        pitches,
        tiedFrom: new Set(sounding.filter((n) => !first || n.start < from).map((n) => n.pitch)),
        tiedTo: new Set(sounding.filter((n) => !last || n.end > to).map((n) => n.pitch)),
      });
      at += length;
    });
  }
  return pieces;
}

/** The MusicXML of one staff's bar; `voice` is also the staff number. */
function barXml(pieces: Piece[], staff: number, barLength: number, beat: number): string {
  // the alteration in force on each line of the staff, as accidentals last until the bar line
  const inForce = new Map<string, number>();
  // eighths and shorter in one beat are beamed together; a rest or a beat breaks the group
  const beamed = pieces.map((p, i) => {
    const groupable = (q: Piece | undefined) => q && q.pitches.length && q.length < DIVISIONS && Math.floor(q.at / beat) === Math.floor(p.at / beat);
    if (!groupable(p)) return '';
    const before = groupable(pieces[i - 1]);
    const after = groupable(pieces[i + 1]);
    return before && after ? 'continue' : before ? 'end' : after ? 'begin' : '';
  });
  return pieces
    .map((piece, i) => {
      if (!piece.pitches.length) {
        const whole = piece.length === barLength;
        const value = VALUES.find((v) => v.length === piece.length)!;
        return `<note><rest${whole ? ' measure="yes"' : ''}/><duration>${piece.length}</duration><voice>${staff}</voice>${
          whole ? '' : `<type>${value.type}</type>${value.dot ? '<dot/>' : ''}`
        }<staff>${staff}</staff></note>`;
      }
      const value = VALUES.find((v) => v.length === piece.length)!;
      return piece.pitches
        .map((pitch, k) => {
          const [step, alter] = SPELLING[pitch % 12];
          const octave = Math.floor(pitch / 12) - 1;
          const line = `${step}${octave}`;
          const from = piece.tiedFrom.has(pitch);
          const to = piece.tiedTo.has(pitch);
          let accidental = '';
          if (!from && (inForce.get(line) ?? 0) !== alter) accidental = `<accidental>${alter ? 'sharp' : 'natural'}</accidental>`;
          inForce.set(line, alter);
          const ties = (from ? '<tie type="stop"/>' : '') + (to ? '<tie type="start"/>' : '');
          const tied = (from ? '<tied type="stop"/>' : '') + (to ? '<tied type="start"/>' : '');
          return (
            `<note>${k ? '<chord/>' : ''}<pitch><step>${step}</step>${alter ? `<alter>${alter}</alter>` : ''}<octave>${octave}</octave></pitch>` +
            `<duration>${piece.length}</duration>${ties}<voice>${staff}</voice><type>${value.type}</type>${value.dot ? '<dot/>' : ''}${accidental}` +
            `<staff>${staff}</staff>${!k && beamed[i] ? `<beam number="1">${beamed[i]}</beam>` : ''}${tied ? `<notations>${tied}</notations>` : ''}</note>`
          );
        })
        .join('');
    })
    .join('');
}

/**
 * Writes `notes` as a piano score in MusicXML: a grand staff split at middle C, in C, every
 * start and end snapped to `grid` sixteenths. A note always lasts at least one step.
 */
export function scoreXml(notes: ScoreNote[], { bpm, signature }: ScoreTime, grid: number): string {
  const [beats, unit] = signature.split('/').map(Number);
  const barLength = (beats * 16) / unit;
  // a beat of 6/8 is a dotted quarter
  const beat = unit === 8 ? 6 : 16 / unit;
  const snap = (quarters: number) => Math.max(0, Math.round((quarters * DIVISIONS) / grid) * grid);
  const snapped = notes
    .map((n) => {
      const start = snap(n.start);
      return { pitch: n.pitch, start, end: Math.max(start + grid, snap(n.end)) };
    })
    .sort((a, b) => a.start - b.start);
  // snapping can run a note into the next strike of its key, which then ends it
  for (const [i, n] of snapped.entries()) {
    const next = snapped.find((m, j) => j > i && m.pitch === n.pitch);
    if (next && next.start < n.end) n.end = next.start;
  }
  const kept = snapped.filter((n) => n.end > n.start);
  const bars = Math.max(1, Math.ceil(Math.max(0, ...kept.map((n) => n.end)) / barLength));
  const staves = [kept.filter((n) => n.pitch >= MIDDLE_C), kept.filter((n) => n.pitch < MIDDLE_C)];

  const measures = Array.from({ length: bars }, (_, bar) => {
    const attributes =
      bar === 0
        ? `<attributes><divisions>${DIVISIONS}</divisions><key><fifths>0</fifths></key><time><beats>${beats}</beats><beat-type>${unit}</beat-type></time>` +
          `<staves>2</staves><clef number="1"><sign>G</sign><line>2</line></clef><clef number="2"><sign>F</sign><line>4</line></clef></attributes>` +
          `<direction placement="above"><direction-type><metronome><beat-unit>quarter</beat-unit><per-minute>${bpm}</per-minute></metronome></direction-type><sound tempo="${bpm}"/></direction>`
        : '';
    const [treble, bass] = staves.map((staff, i) => barXml(barPieces(staff, bar * barLength, barLength, beat), i + 1, barLength, beat));
    return `<measure number="${bar + 1}">${attributes}${treble}<backup><duration>${barLength}</duration></backup>${bass}</measure>`;
  });

  return (
    '<?xml version="1.0" encoding="UTF-8"?><score-partwise version="3.1">' +
    `<part-list><score-part id="P1"><part-name/></score-part></part-list>` +
    `<part id="P1">${measures.join('')}</part></score-partwise>`
  );
}
