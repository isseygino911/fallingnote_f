import type { KeyboardEvent, MouseEvent, PointerEvent } from 'react';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { VerovioToolkit } from 'verovio/esm';
import { noteAround } from '../sheet/Score.tsx';
import { loadVerovio } from '../sheet/verovio.ts';
import type { TakeNote } from './liveTake.ts';
import type { ScoreTarget } from './notation.ts';
import { pieceStart, scoreXml, targetOf, writtenName } from './notation.ts';
import type { Clip, Sheet, SheetNote } from './sheet.ts';
import {
  barLength,
  changeNotes,
  clearSpan,
  copyNotes,
  noteEnd,
  pasteClip,
  placeNote,
  removeNote,
  removeNotes,
  sheetEnd,
  toggledDot,
} from './sheet.ts';
import type { Anchor } from './sheetDrop.ts';
import { dropLabel, nearestTime, staffPitch, xAt } from './sheetDrop.ts';
import type { PaletteSymbol } from './SheetPalette.tsx';
import { applySymbol, LENGTHS, SheetPalette, SymbolIcon } from './SheetPalette.tsx';
import type { SheetPlayer } from './sheetPlayer.ts';

/** Verovio's zoom in percent, as on Sheet's pages. */
const SCALE = 50;
/** Pixels left above the playing system when it is scrolled to. */
const SCROLL_MARGIN = 8;
/** Pixels a press moves before it is a drag rather than a click. */
const DRAG_START = 4;

export type SheetMode = 'write' | 'edit';

interface Props {
  sheet: Sheet;
  /** keys still down in Write mode, drawn but not yet on the sheet */
  pending: TakeNote[];
  mode: SheetMode;
  onMode: (mode: SheetMode) => void;
  player: SheetPlayer;
  /** sixteenths a note moves by */
  grid: number;
  /** makes `next` the sheet, a step undo takes back */
  onEdit: (next: Sheet) => void;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  onClear: () => void;
}

/** The written pieces of note `id` on the page. */
const piecesOf = (host: Element, id: string) => [...host.querySelectorAll(`.note[id^="${id}."]`)];

/** Where note `id`'s first written tie is: the start of its second piece, if it has one. */
function firstTie(host: Element, id: string): number | null {
  const starts = piecesOf(host, id).map((p) => pieceStart(p.id)).sort((a, b) => a - b);
  return starts[1] ?? null;
}

/** The middle of a box on the page, across or down. */
const middle = (box: DOMRect, axis: 'x' | 'y') => (axis === 'x' ? (box.left + box.right) / 2 : (box.top + box.bottom) / 2);

/** Where a drop at (x, y) lands: the staff, the key of the line or space, the time on the grid, and that spot on the page. */
interface Spot {
  staff: 1 | 2;
  pitch: number;
  at: number;
  x: number;
  y: number;
  /** the staff's middle line, where a rest is drawn */
  restY: number;
}

function spotAt(page: Element, x: number, y: number, grid: number, bar: number): Spot | null {
  // the bar across from x, nearest y when systems are stacked
  let index = -1;
  let nearest = Infinity;
  [...page.querySelectorAll('.measure')].forEach((measure, i) => {
    const box = measure.getBoundingClientRect();
    if (x < box.left || x > box.right) return;
    const distance = Math.max(box.top - y, 0, y - box.bottom);
    if (distance < nearest) [index, nearest] = [i, distance];
  });
  if (index < 0) return null;
  const measure = page.querySelectorAll('.measure')[index];
  // Verovio draws a staff's five lines as its first paths
  const staves = [...measure.querySelectorAll(':scope > .staff')].map((staff, i) => {
    const lines = [...staff.querySelectorAll(':scope > path')].map((line) => line.getBoundingClientRect());
    return { staff: (i + 1) as 1 | 2, top: middle(lines[0], 'y'), bottom: middle(lines[4], 'y'), left: lines[0].left, right: lines[0].right };
  });
  const { staff, top, bottom, left, right } = staves.reduce((a, b) => (Math.abs(y - (a.top + a.bottom) / 2) <= Math.abs(y - (b.top + b.bottom) / 2) ? a : b));
  const step = (bottom - top) / 8;
  const steps = Math.round((bottom - y) / step);

  const barStart = index * bar;
  // the clef and time signature of a system's first bar come before its first note
  const marks = [...measure.querySelectorAll('.clef, .keySig, .meterSig')].map((m) => m.getBoundingClientRect().right);
  const anchors: Anchor[] = [
    { at: barStart, x: Math.max(left, ...marks) + 3 * step },
    { at: barStart + bar, x: right - 2 * step },
  ];
  for (const element of measure.querySelectorAll('.note, .rest')) {
    const target = targetOf(element.id);
    if (!target) continue;
    const at = target.kind === 'rest' ? target.start : pieceStart(element.id);
    anchors.push({ at, x: middle((element.querySelector('.notehead') ?? element).getBoundingClientRect(), 'x') });
  }
  const at = nearestTime(x, anchors, barStart, barStart + bar, grid);
  return { staff, pitch: staffPitch(staff, steps), at, x: xAt(at, anchors), y: bottom - steps * step, restY: (top + bottom) / 2 };
}

/** The note of the sheet drawn at (x, y). */
function noteUnder(page: Element, x: number, y: number) {
  const element = document.elementFromPoint(x, y)?.closest('.sheet-paper .note') ?? noteAround(page, x, y);
  const target = element && targetOf(element.id);
  return target?.kind === 'note' ? target : null;
}

/** Keeps the click that ends a drag from also selecting or seeking. */
function swallowNextClick() {
  const swallow = (event: Event) => event.stopPropagation();
  window.addEventListener('click', swallow, { capture: true, once: true });
  setTimeout(() => window.removeEventListener('click', swallow, { capture: true }), 0);
}

/** What is being dragged: a palette symbol, or a note of the sheet being moved. */
type Dragged = { kind: 'symbol'; symbol: PaletteSymbol } | { kind: 'move'; note: SheetNote };

/** A box dragged on the paper, in page pixels, that selects the notes it touches. */
interface Band {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** The notes of the sheet drawn inside `band`. */
function notesIn(page: Element, band: Band): string[] {
  const ids = new Set<string>();
  for (const element of page.querySelectorAll('.note')) {
    const box = element.getBoundingClientRect();
    const target = targetOf(element.id);
    if (target?.kind !== 'note') continue;
    if (box.right >= band.left && box.left <= band.right && box.bottom >= band.top && box.top <= band.bottom) ids.add(target.id);
  }
  return [...ids];
}

interface Drag {
  dragged: Dragged;
  x: number;
  y: number;
  spot: Spot | null;
  /** what the drop would do, in words */
  label: string | null;
}

/** The piano part as a score: written while played, edited by clicking a note or rest, and played back. */
export function SheetPanel(props: Props) {
  const { sheet, pending, mode, onMode, player, grid, onEdit, canUndo, canRedo, onUndo, onRedo, onClear } = props;
  const section = useRef<HTMLElement>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const host = useRef<HTMLDivElement>(null);
  const [toolkit, setToolkit] = useState<VerovioToolkit | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [width, setWidth] = useState(0);
  // the selected notes, or one rest
  const [selected, setSelected] = useState<ScoreTarget[]>([]);
  // a bar picked by clicking its empty space: its notes are what the selection acts on
  const [selectedBar, setSelectedBar] = useState<number | null>(null);
  const [clip, setClip] = useState<Clip | null>(null);
  const [band, setBand] = useState<Band | null>(null);
  const [splitAt, setSplitAt] = useState<number | null>(null);
  // counts drawings, so the marks on notes are put back after each
  const [drawn, setDrawn] = useState(0);
  const [drag, setDrag] = useState<Drag | null>(null);
  const empty = !sheet.notes.length && !pending.length;
  const editing = mode === 'edit';
  // Edit mode always shows a bar after the last note, to drop notes in
  const blank = empty && !editing;
  const bar = barLength(sheet.signature);
  const bars = editing ? Math.ceil(sheetEnd(sheet) / bar) + 1 : 1;

  useEffect(() => {
    let cancelled = false;
    let made: VerovioToolkit | undefined;
    loadVerovio()
      .then((create) => {
        if (cancelled) return;
        made = create();
        setToolkit(made);
      })
      .catch((reason: Error) => !cancelled && setError(reason.message));
    return () => {
      cancelled = true;
      made?.destroy();
    };
  }, []);

  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => setWidth(Math.round(entry.contentRect.width)));
    observer.observe(scroller.current!);
    return () => observer.disconnect();
  }, []);

  // a note that an edit or undo took away is no longer selected
  const selection = useMemo(
    () => selected.filter((t) => t.kind === 'rest' || sheet.notes.some((n) => n.id === t.id)),
    [selected, sheet],
  );
  const selectedNotes = sheet.notes.filter((n) => selection.some((t) => t.kind === 'note' && t.id === n.id));
  const selectedIds = selectedNotes.map((n) => n.id);
  const selectedRest = selection[0]?.kind === 'rest' ? selection[0] : null;
  // the selected notes, or else the notes starting in the selected bar
  const actingNotes = selectedNotes.length
    ? selectedNotes
    : sheet.notes.filter((n) => selectedBar !== null && Math.floor(n.start / bar) === selectedBar);
  const actingIds = actingNotes.map((n) => n.id);

  useEffect(() => {
    if (!toolkit || !width) return;
    // a burst of notes is drawn once, on the next frame
    const frame = requestAnimationFrame(() => {
      const page = host.current!;
      if (blank) {
        page.innerHTML = '';
        return;
      }
      toolkit.setOptions({
        scale: SCALE,
        // with svgViewBox, a page this wide in Verovio units is exactly `width` CSS pixels wide
        pageWidth: Math.round((width * 100) / SCALE),
        pageHeight: 60000,
        adjustPageHeight: true,
        svgViewBox: true,
        header: 'none',
        footer: 'none',
        // in Edit mode the last line is stretched across too, so its bars are wide enough to drop into
        minLastJustification: editing ? 0 : 0.8,
      });
      const held = pending.map((note, i) => ({ ...note, id: `h${i}` }));
      toolkit.loadData(scoreXml({ ...sheet, notes: [...sheet.notes, ...held] }, bars));
      page.innerHTML = toolkit.renderToSVG(1);
      if (mode === 'write' && !player.playing) scroller.current!.scrollTop = scroller.current!.scrollHeight;
      setDrawn((n) => n + 1);
    });
    return () => cancelAnimationFrame(frame);
  }, [toolkit, width, sheet, pending, blank, bars, editing, mode, player]);

  // marks the selection, and finds where the selected note's first written tie is
  useEffect(() => {
    const page = host.current!;
    for (const marked of page.querySelectorAll('.selected')) marked.classList.remove('selected');
    for (const target of selection) {
      if (target.kind === 'note') for (const piece of piecesOf(page, target.id)) piece.classList.add('selected');
      else page.querySelector(`[id="r.${target.staff}.${target.start}.${target.length}"]`)?.classList.add('selected');
    }
    // a selected bar is shaded behind its notes
    page.querySelector('.bar-mark')?.remove();
    const measure = selectedBar === null ? null : page.querySelectorAll<SVGGraphicsElement>('.measure')[selectedBar];
    if (measure) {
      const box = measure.getBBox();
      const shade = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
      shade.setAttribute('class', 'bar-mark');
      for (const [name, value] of Object.entries({ x: box.x, y: box.y, width: box.width, height: box.height })) shade.setAttribute(name, String(value));
      measure.prepend(shade);
    }
    const [only] = selection;
    setSplitAt(selection.length === 1 && only.kind === 'note' ? firstTie(page, only.id) : null);
  }, [selection, selectedBar, drawn]);

  // lights the pieces sounding now and keeps their system in view
  const playing = player.playing;
  useEffect(() => {
    if (!playing) return;
    const page = host.current!;
    const view = scroller.current!;
    let shown: Element[] = [];
    let system: Element | null = null;
    let raf = requestAnimationFrame(function frame() {
      const at = player.position();
      const lit = sheet.notes
        .filter((n) => n.start <= at && at < noteEnd(n))
        .flatMap((n) => piecesOf(page, n.id).filter((p) => pieceStart(p.id) <= at).slice(-1));
      if (lit.length !== shown.length || lit.some((p, i) => p !== shown[i])) {
        for (const piece of shown) piece.classList.remove('playing');
        for (const piece of lit) piece.classList.add('playing');
        shown = lit;
        const current = lit[0]?.closest('.system');
        if (current && current !== system) {
          system = current;
          // only a system not wholly in view is scrolled to
          const box = current.getBoundingClientRect();
          const frame = view.getBoundingClientRect();
          if (box.top < frame.top || box.bottom > frame.bottom) {
            view.scrollTo({ top: view.scrollTop + box.top - frame.top - SCROLL_MARGIN });
          }
        }
      }
      raf = requestAnimationFrame(frame);
    });
    return () => {
      cancelAnimationFrame(raf);
      for (const piece of shown) piece.classList.remove('playing');
    };
  }, [player, playing, sheet, drawn]);

  /** Selects `targets`, or bar number `barIndex`; one replaces the other. */
  const choose = (targets: ScoreTarget[], barIndex: number | null = null) => {
    setSelected(targets);
    setSelectedBar(barIndex);
  };

  const select = (targets: ScoreTarget[], barIndex: number | null = null) => {
    choose(targets, barIndex);
    section.current!.focus({ preventScroll: true });
  };

  const edit = (next: Sheet, select?: ScoreTarget[]) => {
    onEdit(next);
    if (select !== undefined) choose(select);
  };

  const asTargets = (ids: string[]): ScoreTarget[] => ids.map((id) => ({ kind: 'note', id }));

  const copy = () => setClip(copyNotes(sheet, actingIds));

  /**
   * Pastes on the selected rest, or else in the selected bar, the bar after the selected notes, or
   * the bar the sheet plays from, keeping the notes' place in their bar.
   */
  const paste = () => {
    if (!clip) return;
    const after =
      selectedBar ?? (selectedNotes.length ? Math.ceil(Math.max(...selectedNotes.map(noteEnd)) / bar) : Math.floor(player.from / bar));
    const at = selectedRest ? selectedRest.start : after * bar + clip.lead;
    const pasted = pasteClip(sheet, clip, at);
    edit(pasted.sheet, asTargets(pasted.ids));
  };

  /** What a drop of `dragged` at (x, y) makes of the sheet, and what to select and hear after. */
  const dropped = (dragged: Dragged, spot: Spot | null, x: number, y: number) => {
    const page = host.current!;
    const length = dragged.kind === 'move' ? dragged.note.length : 'length' in dragged.symbol ? dragged.symbol.length : 0;
    if (dragged.kind === 'move' || dragged.symbol.kind === 'note') {
      if (!spot) return null;
      const from = dragged.kind === 'move' ? removeNote(sheet, dragged.note.id) : sheet;
      const placed = placeNote(from, { pitch: spot.pitch, start: spot.at, length });
      return { sheet: placed.sheet, select: asTargets([placed.id]), sound: spot.pitch, length };
    }
    if (dragged.symbol.kind === 'rest') {
      return spot && { sheet: clearSpan(sheet, spot.staff, spot.at, spot.at + length), select: [] };
    }
    const target = noteUnder(page, x, y);
    const applied = target && applySymbol(sheet, dragged.symbol, target, firstTie(page, target.id));
    return applied && { sheet: applied.sheet, select: applied.select === undefined ? [target] : applied.select ? [applied.select] : [] };
  };

  /** Starts following a press on a symbol or note; it becomes a drag once it moves. */
  const press = (dragged: Dragged, event: PointerEvent) => {
    if (event.button !== 0) return;
    const page = host.current!;
    const origin = { x: event.clientX, y: event.clientY };
    let dragging = false;
    const follow = (e: globalThis.PointerEvent) => {
      if (!dragging && Math.hypot(e.clientX - origin.x, e.clientY - origin.y) < DRAG_START) return;
      dragging = true;
      const spot = spotAt(page, e.clientX, e.clientY, grid, bar);
      let label: string | null = null;
      if (dragged.kind === 'move' || dragged.symbol.kind === 'note') label = spot && dropLabel(spot.pitch, spot.at, sheet.signature);
      else if (dragged.symbol.kind === 'rest') label = spot && `Rest${dropLabel(spot.pitch, spot.at, sheet.signature).replace(/^[^·]*/, ' ')}`;
      else {
        const target = noteUnder(page, e.clientX, e.clientY);
        const note = target && sheet.notes.find((n) => n.id === target.id);
        label = note ? writtenName(note.pitch, note.flat) : null;
      }
      setDrag({ dragged, x: e.clientX, y: e.clientY, spot, label });
    };
    const stop = (e: globalThis.PointerEvent) => {
      window.removeEventListener('pointermove', follow);
      window.removeEventListener('pointerup', stop);
      window.removeEventListener('pointercancel', stop);
      if (!dragging) return;
      setDrag(null);
      swallowNextClick();
      if (e.type === 'pointercancel') return;
      const result = dropped(dragged, spotAt(page, e.clientX, e.clientY, grid, bar), e.clientX, e.clientY);
      if (!result) return;
      edit(result.sheet, result.select);
      if ('sound' in result && result.sound !== undefined) player.audition(result.sound, result.length);
      section.current!.focus({ preventScroll: true });
    };
    window.addEventListener('pointermove', follow);
    window.addEventListener('pointerup', stop);
    window.addEventListener('pointercancel', stop);
  };

  /** Starts a box from a press on the paper; once it moves, the notes it touches are selected. */
  const pressBand = (event: PointerEvent) => {
    const page = host.current!;
    const origin = { x: event.clientX, y: event.clientY };
    // Shift adds to the notes already selected
    const kept = event.shiftKey ? selectedIds : [];
    let box: Band | null = null;
    const follow = (e: globalThis.PointerEvent) => {
      if (!box && Math.hypot(e.clientX - origin.x, e.clientY - origin.y) < DRAG_START) return;
      box = {
        left: Math.min(origin.x, e.clientX),
        top: Math.min(origin.y, e.clientY),
        right: Math.max(origin.x, e.clientX),
        bottom: Math.max(origin.y, e.clientY),
      };
      setBand(box);
      choose(asTargets([...new Set([...kept, ...notesIn(page, box)])]));
    };
    const stop = () => {
      window.removeEventListener('pointermove', follow);
      window.removeEventListener('pointerup', stop);
      window.removeEventListener('pointercancel', stop);
      if (!box) return;
      setBand(null);
      swallowNextClick();
      section.current!.focus({ preventScroll: true });
    };
    window.addEventListener('pointermove', follow);
    window.addEventListener('pointerup', stop);
    window.addEventListener('pointercancel', stop);
  };

  /** In Edit mode a press on a note may drag it somewhere else, and one on the paper may draw a selection box. */
  const pressScore = (event: PointerEvent) => {
    if (!editing || player.playing || event.button !== 0) return;
    const target = targetOf((event.target as Element).closest('.note')?.id ?? '');
    const note = target?.kind === 'note' && sheet.notes.find((n) => n.id === target.id);
    if (note) press({ kind: 'move', note }, event);
    else pressBand(event);
  };

  // a moved note is drawn as the longest plain value that fits in it
  const dragged = drag?.dragged;
  const dragShape: PaletteSymbol | null = !dragged
    ? null
    : dragged.kind === 'symbol'
      ? dragged.symbol
      : { kind: 'note', length: LENGTHS.find((l) => l <= dragged.note.length)! };
  // a note or rest shows where it will land
  const placing = dragShape?.kind === 'note' || dragShape?.kind === 'rest';

  const clickScore = (event: MouseEvent) => {
    const target = event.target as Element;
    const page = host.current!;
    const element = target.closest('.note, .rest, .mRest') ?? noteAround(page, event.clientX, event.clientY);
    const found = element && targetOf(element.id);
    // Shift-click adds a note to the selected notes, or takes it out
    if (found?.kind === 'note' && event.shiftKey && !selectedRest) {
      const ids = selectedIds.includes(found.id) ? selectedIds.filter((id) => id !== found.id) : [...selectedIds, found.id];
      return select(asTargets(ids));
    }
    if (found) return select([found]);
    // a click elsewhere in a bar, even on the paper between its lines, plays from that bar
    const index = [...page.querySelectorAll('.measure')].findIndex((measure) => {
      const box = measure.getBoundingClientRect();
      return event.clientX >= box.left && event.clientX <= box.right && event.clientY >= box.top && event.clientY <= box.bottom;
    });
    // and selects it, to paste into or to copy
    if (index >= 0) player.seek(index * bar);
    select([], index >= 0 ? index : null);
  };

  const keyDown = (event: KeyboardEvent) => {
    const command = event.metaKey || event.ctrlKey;
    const key = event.key.toLowerCase();
    const ids = actingIds;
    const [first] = actingNotes;
    let handled = true;
    if (command && key === 'z') {
      if (event.shiftKey) onRedo();
      else onUndo();
    } else if (command && key === 'c' && ids.length) {
      copy();
    } else if (command && key === 'v' && clip) {
      paste();
    } else if (event.key === ' ') {
      if (playing) player.pause();
      else player.play();
    } else if (event.key === 'Escape') {
      choose([]);
    } else if (ids.length && !command) {
      const length = LENGTHS[Number(event.key) - 1];
      if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
        const step = (event.shiftKey ? 12 : 1) * (event.key === 'ArrowUp' ? 1 : -1);
        edit(changeNotes(sheet, ids, (n) => ({ ...n, pitch: n.pitch + step })));
      } else if ((event.key === 'ArrowLeft' || event.key === 'ArrowRight') && event.altKey) {
        const next = sheet.notes[sheet.notes.indexOf(first) + (event.key === 'ArrowRight' ? 1 : -1)];
        if (next) choose(asTargets([next.id]));
      } else if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
        const by = event.key === 'ArrowRight' ? grid : -grid;
        // the notes move together, so none is pushed before the start
        if (first.start + by >= 0) edit(changeNotes(sheet, ids, (n) => ({ ...n, start: n.start + by })));
      } else if (length) {
        edit(changeNotes(sheet, ids, (n) => ({ ...n, length })));
      } else if (event.key === '.') {
        edit(changeNotes(sheet, ids, (n) => ({ ...n, length: toggledDot(n.length) ?? n.length })));
      } else if (event.key === 'Backspace' || event.key === 'Delete') {
        edit(removeNotes(sheet, ids), []);
      } else handled = false;
    } else handled = false;
    if (!handled) return;
    event.preventDefault();
    // keeps the drum pads' window listener from also taking the key
    event.stopPropagation();
  };

  return (
    <section
      ref={section}
      className="sheet"
      id="sheet-panel"
      aria-label="Sheet music of what you play"
      tabIndex={-1}
      onKeyDown={keyDown}
    >
      <div className="sheet-head">
        <h2>Sheet</h2>
        <div className="group" role="group" aria-label="Keyboard">
          {(['write', 'edit'] as const).map((option) => (
            <button
              key={option}
              type="button"
              className="toggle"
              aria-pressed={mode === option}
              title={option === 'write' ? 'Keys you play are added after the last bar' : 'Keys only sound; click notes to edit them'}
              onClick={() => onMode(option)}
            >
              {option === 'write' ? 'Write' : 'Edit'}
            </button>
          ))}
        </div>
        <div className="group" role="group" aria-label="Playback">
          <button type="button" className="toggle" aria-label="Back to start" title="Back to start" disabled={empty} onClick={() => player.seek(0)}>
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M6 6h2v12H6zM9.5 12l8.5 6V6z" />
            </svg>
          </button>
          <button
            type="button"
            className="toggle"
            aria-label={playing ? 'Pause sheet' : 'Play sheet'}
            title={playing ? 'Pause (space)' : 'Play the sheet (space)'}
            aria-pressed={playing}
            disabled={!sheet.notes.length}
            onClick={() => (playing ? player.pause() : player.play())}
          >
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d={playing ? 'M7 5h4v14H7zM13 5h4v14h-4z' : 'M8 5l11 7-11 7z'} />
            </svg>
          </button>
        </div>
        <p className="sheet-hint">
          {empty
            ? editing
              ? 'Drag a symbol onto the staff.'
              : 'Play to write. Notes land on the loop tempo.'
            : `${sheet.signature} · ${sheet.bpm} BPM · from bar ${Math.floor(player.from / bar) + 1}`}
        </p>
        <button type="button" className="toggle" onClick={onUndo} disabled={!canUndo} title="Undo (⌘Z)">
          Undo
        </button>
        <button type="button" className="toggle" onClick={onRedo} disabled={!canRedo} title="Redo (⇧⌘Z)">
          Redo
        </button>
        <button type="button" className="toggle" onClick={onClear} disabled={!sheet.notes.length}>
          Clear
        </button>
      </div>
      {editing && (
        <SheetPalette
          sheet={sheet}
          selected={selection.length ? selection : asTargets(actingIds)}
          splitAt={splitAt}
          onEdit={edit}
          onPress={(symbol, event) => press({ kind: 'symbol', symbol }, event)}
        >
          <span className="palette-actions">
            <button type="button" className="toggle palette-symbol" title="Copy (⌘C / Ctrl+C)" aria-label="Copy" disabled={!actingIds.length} onClick={copy}>
              <svg className="symbol" viewBox="0 0 24 32" aria-hidden="true">
                <rect x="8" y="11" width="11" height="13" rx="1.5" fill="none" stroke="currentColor" strokeWidth="1.8" />
                <path d="M5 20V9.5A1.5 1.5 0 0 1 6.5 8H15" fill="none" stroke="currentColor" strokeWidth="1.8" />
              </svg>
            </button>
            <button type="button" className="toggle palette-symbol" title="Paste (⌘V / Ctrl+V)" aria-label="Paste" disabled={!clip} onClick={paste}>
              <svg className="symbol" viewBox="0 0 24 32" aria-hidden="true">
                <rect x="5" y="8" width="14" height="17" rx="1.5" fill="none" stroke="currentColor" strokeWidth="1.8" />
                <rect x="9" y="6" width="6" height="4" rx="1" fill="currentColor" />
                <path d="M8.5 15h7M8.5 19h7" stroke="currentColor" strokeWidth="1.6" />
              </svg>
            </button>
            {actingIds.length > 0 && (
              <button
                type="button"
                className="toggle palette-symbol palette-delete"
                title="Delete (Backspace)"
                aria-label={actingIds.length > 1 ? `Delete ${actingIds.length} notes` : 'Delete note'}
                onClick={() => edit(removeNotes(sheet, actingIds), [])}
              >
                <svg className="symbol" viewBox="0 0 24 32" aria-hidden="true">
                  <path d="M6 10l12 12M18 10L6 22" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" />
                </svg>
              </button>
            )}
          </span>
        </SheetPalette>
      )}
      <div className="sheet-scroll" ref={scroller}>
        {error && <p role="alert">Could not load the notation: {error}</p>}
        <div className="sheet-paper" ref={host} hidden={blank} onClick={clickScore} onPointerDown={pressScore} />
      </div>
      {band && (
        <div
          className="select-band"
          aria-hidden="true"
          style={{ left: band.left, top: band.top, width: band.right - band.left, height: band.bottom - band.top }}
        />
      )}
      {drag && (
        <div className="drag-layer" aria-hidden="true">
          {drag.spot && placing && (
            <span
              className={dragShape?.kind === 'rest' ? 'drop-mark rest' : 'drop-mark'}
              style={{ left: drag.spot.x, top: dragShape?.kind === 'rest' ? drag.spot.restY : drag.spot.y }}
            />
          )}
          <span className="drag-symbol" style={{ left: drag.x, top: drag.y }}>
            <SymbolIcon symbol={dragShape!} />
            {drag.label && <span className="drop-label">{drag.label}</span>}
          </span>
        </div>
      )}
    </section>
  );
}
