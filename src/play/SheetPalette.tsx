import type { PointerEvent, ReactNode } from 'react';
import type { ScoreTarget } from './notation.ts';
import type { Sheet } from './sheet.ts';
import { addNote, isBlack, removeNote, setLength, setPitch, tie, toggledDot, toggleFlat, untie } from './sheet.ts';

/** Note values offered, whole to sixteenth, in sixteenths; keys 1 to 5 pick them too. */
export const LENGTHS = [16, 8, 4, 2, 1];
const NAMES: Record<number, string> = { 16: 'whole', 8: 'half', 4: 'quarter', 2: 'eighth', 1: 'sixteenth' };

/** A symbol of the palette. */
export type PaletteSymbol =
  | { kind: 'note' | 'rest'; length: number }
  | { kind: 'sharp' | 'flat' | 'dot' | 'tie' };

const SYMBOLS: PaletteSymbol[] = [
  ...LENGTHS.map((length) => ({ kind: 'note' as const, length })),
  ...LENGTHS.map((length) => ({ kind: 'rest' as const, length })),
  { kind: 'sharp' },
  { kind: 'flat' },
  { kind: 'dot' },
  { kind: 'tie' },
];

export function symbolName(symbol: PaletteSymbol): string {
  if (symbol.kind === 'note' || symbol.kind === 'rest') return `${NAMES[symbol.length]} ${symbol.kind}`;
  return { sharp: 'sharp: a semitone up', flat: 'flat: a semitone down', dot: 'dot', tie: 'tie or untie' }[symbol.kind];
}

/** Where a note added on a rest goes: the middle line of its staff (B4, D3). */
const MIDDLE_LINE = { 1: 71, 2: 50 } as const;

/** `id` a semitone up or down, spelt as a sharp going up and a flat going down. */
function shifted(sheet: Sheet, id: string, by: 1 | -1): Sheet {
  const note = sheet.notes.find((n) => n.id === id)!;
  const moved = setPitch(sheet, id, note.pitch + by);
  const flat = by < 0 && isBlack(note.pitch + by);
  return !!moved.notes.find((n) => n.id === id)?.flat === flat ? moved : toggleFlat(moved, id);
}

/**
 * The sheet after `symbol` is put on `target`: a note value sets a note's length or puts a note
 * on a rest, a rest removes a note, and ♯ ♭ dot and tie change a note. `splitAt` is where the
 * note's first written tie is. Null when the symbol does nothing there.
 */
export function applySymbol(
  sheet: Sheet,
  symbol: PaletteSymbol,
  target: ScoreTarget,
  splitAt: number | null,
): { sheet: Sheet; select?: ScoreTarget | null } | null {
  if (target.kind === 'rest') {
    if (symbol.kind !== 'note') return null;
    const added = addNote(sheet, { pitch: MIDDLE_LINE[target.staff], start: target.start, length: symbol.length });
    return { sheet: added.sheet, select: { kind: 'note', id: added.id } };
  }
  const note = sheet.notes.find((n) => n.id === target.id);
  if (!note) return null;
  switch (symbol.kind) {
    case 'note':
      return { sheet: setLength(sheet, note.id, symbol.length) };
    case 'rest':
      return { sheet: removeNote(sheet, note.id), select: null };
    case 'sharp':
    case 'flat':
      return { sheet: shifted(sheet, note.id, symbol.kind === 'sharp' ? 1 : -1) };
    case 'dot': {
      const dotted = toggledDot(note.length);
      return dotted === null ? null : { sheet: setLength(sheet, note.id, dotted) };
    }
    case 'tie':
      return { sheet: splitAt === null ? tie(sheet, note.id) : untie(sheet, note.id, splitAt) };
  }
}

/** A note head at (9, 25) in a 24 × 32 box, open or filled, with a stem and `flags` flags. */
function Note({ open, stem, flags }: { open: boolean; stem: boolean; flags: number }) {
  return (
    <>
      <ellipse cx="9" cy="25" rx="5.2" ry="3.8" transform="rotate(-22 9 25)" fill={open ? 'none' : 'currentColor'} stroke="currentColor" strokeWidth={open ? 1.8 : 0} />
      {stem && <path d="M13.7 23.5V4" stroke="currentColor" strokeWidth="1.6" />}
      {Array.from({ length: flags }, (_, i) => (
        <path key={i} d={`M13.7 ${4 + i * 5}c0 4 6.5 5 5 11.5`} fill="none" stroke="currentColor" strokeWidth="1.8" />
      ))}
    </>
  );
}

/** An eighth or sixteenth rest: a hook for each flag. */
function FlagRest({ flags }: { flags: number }) {
  return (
    <>
      {Array.from({ length: flags }, (_, i) => (
        <g key={i}>
          <circle cx={9 - i * 2} cy={10 + i * 6} r="2.2" fill="currentColor" />
          <path d={`M9.5 ${11.5 + i * 6}c3 1 5.5 0 7-2.5`} fill="none" stroke="currentColor" strokeWidth="1.6" />
        </g>
      ))}
      <path d="M16.5 9L11 27" stroke="currentColor" strokeWidth="1.7" />
    </>
  );
}

/** The symbol as it is written. */
export function SymbolIcon({ symbol }: { symbol: PaletteSymbol }) {
  let drawing;
  if (symbol.kind === 'note') {
    const { length } = symbol;
    drawing =
      length === 16 ? (
        <ellipse cx="12" cy="20" rx="6.5" ry="4.3" fill="none" stroke="currentColor" strokeWidth="2.6" />
      ) : (
        <Note open={length === 8} stem flags={length === 2 ? 1 : length === 1 ? 2 : 0} />
      );
  } else if (symbol.kind === 'rest') {
    const { length } = symbol;
    drawing =
      length === 16 ? (
        <>
          <path d="M3 12H21" stroke="currentColor" strokeWidth="1.4" />
          <rect x="7.5" y="12" width="9" height="4.5" fill="currentColor" />
        </>
      ) : length === 8 ? (
        <>
          <path d="M3 20H21" stroke="currentColor" strokeWidth="1.4" />
          <rect x="7.5" y="15.5" width="9" height="4.5" fill="currentColor" />
        </>
      ) : length === 4 ? (
        <path d="M10 5l5 6-4.5 4.5 5 6c-3-1.5-6.5-.5-3.5 4.5" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinejoin="round" />
      ) : (
        <FlagRest flags={length === 2 ? 1 : 2} />
      );
  } else if (symbol.kind === 'sharp') {
    drawing = (
      <g stroke="currentColor">
        <path d="M9.5 6v21M14.5 5v21" strokeWidth="1.4" />
        <path d="M6 14l12-3.5M6 21l12-3.5" strokeWidth="3" />
      </g>
    );
  } else if (symbol.kind === 'flat') {
    drawing = <path d="M9 4v22c4-1.5 9-5 8-9-1-3.5-5.5-2.5-8 .5" fill="none" stroke="currentColor" strokeWidth="1.8" />;
  } else if (symbol.kind === 'dot') {
    drawing = <circle cx="12" cy="18" r="3" fill="currentColor" />;
  } else {
    drawing = <path d="M3 15q9 9 18 0q-9 5-18 0z" fill="currentColor" stroke="currentColor" strokeWidth="1" />;
  }
  return (
    <svg className="symbol" viewBox="0 0 24 32" aria-hidden="true">
      {drawing}
    </svg>
  );
}

interface Props {
  sheet: Sheet;
  /** the selected notes, or one rest */
  selected: ScoreTarget[];
  /** where a lone selected note's first written tie is */
  splitAt: number | null;
  /** makes `next` the sheet, selecting `select` when given */
  onEdit: (next: Sheet, select?: ScoreTarget[]) => void;
  /** a press on a symbol, which becomes a drag once it moves */
  onPress: (symbol: PaletteSymbol, event: PointerEvent) => void;
  /** buttons after the symbols */
  children?: ReactNode;
}

/** The plain value of a note's length, and whether it has a dot. */
function valueOf(length: number) {
  const dotted = toggledDot(length);
  const isDotted = dotted !== null && dotted < length;
  return { value: isDotted ? dotted : length, isDotted };
}

/** The symbols to drag onto the sheet, or to click to change every selected note, or the selected rest. */
export function SheetPalette({ sheet, selected, splitAt, onEdit, onPress, children }: Props) {
  const notes = sheet.notes.filter((n) => selected.some((t) => t.kind === 'note' && t.id === n.id)).map((n) => valueOf(n.length));
  const apply = (symbol: PaletteSymbol) => {
    let next = sheet;
    let select: ScoreTarget[] | undefined;
    for (const target of selected) {
      const applied = applySymbol(next, symbol, target, selected.length === 1 ? splitAt : null);
      if (!applied) continue;
      next = applied.sheet;
      if (applied.select !== undefined) select = applied.select ? [applied.select] : [];
    }
    if (next !== sheet) onEdit(next, select);
  };
  return (
    <div className="palette" role="toolbar" aria-label="Symbols: drag one onto the sheet, or click one to change the selection">
      {SYMBOLS.map((symbol) => {
        const name = symbolName(symbol);
        const pressed =
          notes.length > 0 &&
          ((symbol.kind === 'note' && notes.every((n) => n.value === symbol.length)) || (symbol.kind === 'dot' && notes.every((n) => n.isDotted)));
        return (
          <button
            key={name}
            type="button"
            className="toggle palette-symbol"
            data-tip={name}
            aria-label={name}
            aria-pressed={pressed}
            onPointerDown={(event) => onPress(symbol, event)}
            onClick={() => apply(symbol)}
          >
            <SymbolIcon symbol={symbol} />
          </button>
        );
      })}
      {children}
    </div>
  );
}
