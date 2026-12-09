import { useEffect, useMemo, useReducer, useRef, useState } from 'react';
import type { KeyboardEvent as ReactKeyboardEvent, PointerEvent as ReactPointerEvent } from 'react';
import { noteName } from '../shared/key.ts';
import { History } from './history.ts';
import { addNote, moveNote, removeNote, resizeNote, setBars, snap } from './loopEdit.ts';
import { trackColor } from './LoopBar.tsx';
import type { Layer, Looper } from './looper.ts';
import type { Baked } from './loops.ts';
import { HIGHEST, LOWEST, isBlack } from './sheet.ts';
import { Playhead } from './TrackView.tsx';

/** Height of one pitch row, px. */
const ROW = 14;
/** Rows kept above and below the notes, so there is room to add and move. */
const MARGIN = 6;
/** Fewest rows a piano loop shows. */
const MIN_ROWS = 25;
/** How close to a note's right end a press resizes it rather than moving it, px. */
const EDGE = 8;
/** How hard a note added by clicking is. */
const NEW_VELOCITY = 0.8;

interface Drag {
  index: number;
  mode: 'move' | 'resize';
  /** the loop the drag changes: as it was, or with the note the press added */
  base: Baked;
  /** the loop as the drag has made it so far */
  next: Baked;
  x: number;
  y: number;
}

/** The pitches shown, highest first: the pads for drums, else the notes' span with room around it. */
function rowsFor(layer: Layer, notes: Baked['notes'], pads: string[]): number[] {
  if (layer.drums) return pads.map((_, i) => pads.length - 1 - i);
  const pitches = notes.map((n) => n.pitch);
  let low = Math.max(LOWEST, Math.min(60, ...pitches) - MARGIN);
  let high = Math.min(HIGHEST, Math.max(60, ...pitches) + MARGIN);
  while (high - low + 1 < MIN_ROWS) {
    if (high < HIGHEST) high++;
    if (low > LOWEST && high - low + 1 < MIN_ROWS) low--;
  }
  return Array.from({ length: high - low + 1 }, (_, i) => high - i);
}

/** Edits one loop layer's notes: click to add, drag to move, drag the right end to resize, Delete or right-click to remove. */
export function PianoRoll({
  looper,
  layer,
  pads,
  onClose,
}: {
  looper: Looper;
  layer: Layer;
  /** the drum pads' names, pad 0 first */
  pads: string[];
  onClose: () => void;
}) {
  const history = useMemo(() => new History<Baked>({ bars: layer.bars, notes: layer.notes }), [layer.id]);
  const [, changed] = useReducer((n: number) => n + 1, 0);
  const [draft, setDraft] = useState<Baked | null>(null);
  const [selected, setSelected] = useState<number | null>(null);
  const drag = useRef<Drag | null>(null);
  const svg = useRef<SVGSVGElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const loop = draft ?? history.present;
  const { barTicks, grid } = looper;
  const length = loop.bars * barTicks;
  // kept while dragging, so rows do not shift under the pointer
  const rowsRef = useRef<number[]>([]);
  if (!draft) rowsRef.current = rowsFor(layer, loop.notes, pads);
  const rows = rowsRef.current;
  const top = rows[0];

  // opens scrolled to the middle of the notes
  useEffect(() => {
    const pitches = history.present.notes.map((n) => n.pitch);
    const el = body.current;
    if (!el || !pitches.length) return;
    const middle = (Math.max(...pitches) + Math.min(...pitches)) / 2;
    el.scrollTop = (top - middle) * ROW - el.clientHeight / 2;
  }, [history]);

  const apply = (next: Baked) => looper.setLoop(layer.id, next);
  const commit = (next: Baked) => {
    if (next === history.present) return;
    history.push(next);
    apply(next);
    changed();
  };
  const step = (go: 'undo' | 'redo') => {
    history[go]();
    apply(history.present);
    setSelected(null);
    changed();
  };
  const remove = (index: number) => {
    setSelected(null);
    commit(removeNote(history.present, index));
  };

  // keys act only while the editor has focus, as on the sheet
  const keyDown = (e: ReactKeyboardEvent) => {
    if (e.target instanceof HTMLInputElement) return;
    if ((e.key === 'Delete' || e.key === 'Backspace') && selected !== null) remove(selected);
    else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') step(e.shiftKey ? 'redo' : 'undo');
    else if (e.key === 'Escape') onClose();
    else return;
    e.preventDefault();
  };

  /** Where the pointer is, in ticks and as a row's pitch. */
  const at = (e: ReactPointerEvent) => {
    const box = svg.current!.getBoundingClientRect();
    const tick = ((e.clientX - box.left) / box.width) * length;
    const row = Math.min(rows.length - 1, Math.max(0, Math.floor((e.clientY - box.top) / ROW)));
    return { tick, pitch: rows[row], box };
  };

  const press = (e: ReactPointerEvent<SVGSVGElement>) => {
    if (e.button !== 0) return;
    const { tick, pitch, box } = at(e);
    const hit = (e.target as Element).getAttribute('data-index');
    let index: number;
    let mode: Drag['mode'];
    let base = history.present;
    if (hit !== null) {
      index = Number(hit);
      const note = base.notes[index];
      const end = box.left + ((note.tick + note.duration) / length) * box.width;
      mode = !note.drum && end - e.clientX <= EDGE ? 'resize' : 'move';
    } else {
      // a click on an empty spot adds a note there, and dragging on draws out its length
      const start = grid > 1 ? Math.floor(tick / grid) * grid : Math.floor(tick);
      const note = {
        tick: start,
        duration: layer.drums ? 1 : grid || barTicks / 16,
        pitch,
        drum: layer.drums,
        velocity: NEW_VELOCITY,
      };
      base = addNote(base, note, barTicks);
      index = base.notes.length - 1;
      mode = 'resize';
      setDraft(base);
      apply(base);
      looper.preview(layer, base.notes[index]);
    }
    setSelected(index);
    e.currentTarget.closest('section')?.focus();
    drag.current = { index, mode, base, next: base, x: e.clientX, y: e.clientY };
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const move = (e: ReactPointerEvent<SVGSVGElement>) => {
    const d = drag.current;
    if (!d) return;
    const note = d.base.notes[d.index];
    let next: Baked;
    if (d.mode === 'resize') {
      // the end follows the pointer
      next = resizeNote(d.base, d.index, snap(at(e).tick - note.tick, grid), grid, barTicks);
    } else {
      const ticks = ((e.clientX - d.x) / svg.current!.getBoundingClientRect().width) * length;
      const rowsMoved = Math.round((e.clientY - d.y) / ROW);
      next = moveNote(d.base, d.index, snap(note.tick + ticks, grid), note.pitch - rowsMoved, barTicks);
      if (next.notes[d.index].pitch !== d.next.notes[d.index].pitch) looper.preview(layer, next.notes[d.index]);
    }
    d.next = next;
    setDraft(next);
    apply(next);
  };

  const release = () => {
    const d = drag.current;
    if (!d) return;
    drag.current = null;
    // adding a note and drawing out its length is one step
    commit(d.next);
    setDraft(null);
  };

  const beatTicks = barTicks / Number(looper.signature.split('/')[0]);
  const beats = Array.from({ length: Math.round(length / beatTicks) }, (_, i) => i * beatTicks);
  // the quantize grid between the beats, where it is finer than they are
  const steps =
    grid > 1 && grid < beatTicks
      ? Array.from({ length: Math.round(length / grid) }, (_, i) => i * grid).filter((tick) => tick % beatTicks)
      : [];

  return (
    <section
      className={layer.drums ? 'piano-roll drum-loop' : 'piano-roll'}
      aria-label={`Edit ${layer.name}`}
      style={trackColor(layer)}
      tabIndex={-1}
      onKeyDown={keyDown}
    >
      <header>
        <strong className="roll-title">{layer.name}</strong>
        <span className="roll-label">Length</span>
        <div className="group" role="group" aria-label="Loop length">
          <button
            type="button"
            aria-label="One bar shorter"
            title="Make the loop one bar shorter"
            disabled={loop.bars <= 1}
            onClick={() => commit(setBars(history.present, history.present.bars - 1, barTicks))}
          >
            −
          </button>
          <span className="roll-bars">
            {loop.bars} {loop.bars === 1 ? 'bar' : 'bars'}
          </span>
          <button
            type="button"
            aria-label="One bar longer"
            title="Make the loop one bar longer"
            onClick={() => commit(setBars(history.present, history.present.bars + 1, barTicks))}
          >
            +
          </button>
        </div>
        <button type="button" aria-label="Undo" title="Undo" disabled={!history.canUndo} onClick={() => step('undo')}>
          ↶
        </button>
        <button type="button" aria-label="Redo" title="Redo" disabled={!history.canRedo} onClick={() => step('redo')}>
          ↷
        </button>
        <button
          type="button"
          aria-label="Delete note"
          disabled={selected === null}
          onClick={() => selected !== null && remove(selected)}
        >
          Delete note
        </button>
        <p className="hint">Click to add · drag to move · drag the right end to resize · right-click to delete</p>
        <button type="button" aria-label="Close editor" title="Close the note editor (Esc)" onClick={onClose}>
          ×
        </button>
      </header>
      <div className="roll-body" ref={body}>
        <ol className="roll-keys" aria-hidden="true">
          {rows.map((pitch) => (
            <li key={pitch} className={layer.drums ? 'pad-row' : isBlack(pitch) ? 'black' : pitch % 12 === 0 ? 'c' : undefined}>
              {layer.drums ? pads[pitch] : noteName(pitch + 12 * layer.octave)}
            </li>
          ))}
        </ol>
        <div className="roll-grid">
          <svg
            ref={svg}
            viewBox={`0 0 ${length} ${rows.length}`}
            preserveAspectRatio="none"
            style={{ height: rows.length * ROW }}
            onPointerDown={press}
            onPointerMove={move}
            onPointerUp={release}
            onPointerCancel={release}
            onContextMenu={(e) => {
              e.preventDefault();
              const hit = (e.target as Element).getAttribute('data-index');
              if (hit !== null) remove(Number(hit));
            }}
          >
            {rows.map((pitch, i) =>
              !layer.drums && isBlack(pitch) ? (
                <rect key={pitch} className="black-row" x={0} y={i} width={length} height={1} />
              ) : null,
            )}
            {steps.map((tick) => (
              <line key={tick} className="step" x1={tick} x2={tick} y1={0} y2={rows.length} />
            ))}
            {beats.map((tick) => (
              <line key={tick} className={tick % barTicks ? 'beat' : 'bar'} x1={tick} x2={tick} y1={0} y2={rows.length} />
            ))}
            {loop.notes.map((note, i) => (
              <rect
                key={i}
                data-index={i}
                className={i === selected ? 'note selected' : 'note'}
                x={note.tick}
                y={top - note.pitch}
                width={note.drum ? barTicks / 32 : note.duration}
                height={1}
              />
            ))}
          </svg>
          <Playhead
            looper={looper}
            at={(tick) => {
              const loopBar = looper.loopBar(layer, looper.sourceBar(Math.floor(tick / barTicks)));
              return !layer.playing || loopBar === null ? null : (loopBar * barTicks + (tick % barTicks)) / length;
            }}
          />
        </div>
      </div>
    </section>
  );
}
