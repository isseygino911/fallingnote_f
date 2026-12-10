import { useEffect, useRef, useState } from 'react';
import { Icon } from '../Icon.tsx';
import type { CSSProperties, KeyboardEvent as ReactKeyboardEvent, PointerEvent as ReactPointerEvent } from 'react';
import { noteName } from '../shared/key.ts';
import { addNote, moveNotes, removeNotes, resizeNote, setBars, setVelocity, snap } from './loopEdit.ts';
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
  /** the pressed note is moved with the selection or resized, or a box is drawn over notes to select */
  mode: 'move' | 'resize' | 'box';
  /** the note pressed; -1 for a box */
  index: number;
  /** the notes a move takes along */
  moving: number[];
  /** the loop the drag changes: as it was, or with the note the press added */
  base: Baked;
  x: number;
  y: number;
  /** where a box began */
  tick: number;
  pitch: number;
}

/** A box drawn over the notes, in ticks and pitches. */
interface Box {
  from: number;
  to: number;
  low: number;
  high: number;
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

/**
 * Edits one loop layer's notes: click to add, drag to move, drag the right end to resize, Delete or
 * right-click to remove. ⇧-click adds a note to the selection and ⇧-drag boxes several, which then
 * move, delete and take a velocity together. Every edit is a step of the tracks' Undo.
 */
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
  const [selected, setSelected] = useState<number[]>([]);
  const [box, setBox] = useState<Box | null>(null);
  const drag = useRef<Drag | null>(null);
  /** the loop before an edit still being made, as a drag or the velocity slider makes it */
  const before = useRef<Baked | null>(null);
  const svg = useRef<SVGSVGElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const loop: Baked = { bars: layer.bars, notes: layer.notes };
  const { barTicks, grid } = looper;
  const length = loop.bars * barTicks;
  // kept while dragging, so rows do not shift under the pointer
  const rowsRef = useRef<number[]>([]);
  if (!drag.current) rowsRef.current = rowsFor(layer, loop.notes, pads);
  const rows = rowsRef.current;
  const top = rows[0];
  // an undo elsewhere may have taken selected notes away
  const chosen = selected.filter((index) => index < loop.notes.length);

  // opens scrolled to the middle of the notes
  useEffect(() => {
    const pitches = layer.notes.map((n) => n.pitch);
    const el = body.current;
    if (!el || !pitches.length) return;
    const middle = (Math.max(...pitches) + Math.min(...pitches)) / 2;
    el.scrollTop = (top - middle) * ROW - el.clientHeight / 2;
  }, [layer.id]);

  /** Shows and plays `next` while an edit is being made; `finish` makes it a step. */
  const apply = (next: Baked) => {
    before.current ??= loop;
    looper.setLoop(layer.id, next);
  };
  /** Makes what `apply` has done since the edit began one step of Undo. */
  const finish = () => {
    const from = before.current;
    before.current = null;
    const made: Baked = { bars: layer.bars, notes: layer.notes };
    if (!from || (from.bars === made.bars && from.notes === made.notes)) return;
    looper.setLoop(layer.id, from);
    looper.setLoop(layer.id, made, true);
  };
  const commit = (next: Baked) => {
    if (next !== loop) looper.setLoop(layer.id, next, true);
  };
  const step = (go: 'revert' | 'redo') => {
    looper[go]();
    setSelected([]);
  };
  const remove = (indices: number[]) => {
    setSelected([]);
    commit(removeNotes(loop, indices));
  };

  // keys act only while the editor has focus, as on the sheet
  const keyDown = (e: ReactKeyboardEvent) => {
    if (e.target instanceof HTMLInputElement) return;
    const command = e.metaKey || e.ctrlKey;
    if ((e.key === 'Delete' || e.key === 'Backspace') && chosen.length) remove(chosen);
    else if (command && e.key.toLowerCase() === 'z') step(e.shiftKey ? 'redo' : 'revert');
    else if (command && e.key.toLowerCase() === 'a') setSelected(loop.notes.map((_, i) => i));
    else if (e.key === 'Escape') onClose();
    else return;
    e.preventDefault();
  };

  /** Where the pointer is, in ticks and as a row's pitch. */
  const at = (e: ReactPointerEvent) => {
    const rect = svg.current!.getBoundingClientRect();
    const tick = ((e.clientX - rect.left) / rect.width) * length;
    const row = Math.min(rows.length - 1, Math.max(0, Math.floor((e.clientY - rect.top) / ROW)));
    return { tick, pitch: rows[row], rect };
  };

  const press = (e: ReactPointerEvent<SVGSVGElement>) => {
    if (e.button !== 0) return;
    const { tick, pitch, rect } = at(e);
    const hit = (e.target as Element).getAttribute('data-index');
    const pressed = { x: e.clientX, y: e.clientY, tick, pitch };
    e.currentTarget.closest('section')?.focus();
    e.currentTarget.setPointerCapture(e.pointerId);
    if (hit !== null) {
      const index = Number(hit);
      const note = loop.notes[index];
      const end = rect.left + ((note.tick + note.duration) / length) * rect.width;
      const mode = !note.drum && end - e.clientX <= EDGE ? 'resize' : 'move';
      // ⇧ adds the note to the selection or takes it out; a note outside the selection becomes it
      const moving = e.shiftKey
        ? chosen.includes(index)
          ? chosen.filter((i) => i !== index)
          : [...chosen, index]
        : chosen.includes(index)
          ? chosen
          : [index];
      setSelected(moving);
      drag.current = { ...pressed, mode, index, moving, base: loop };
    } else if (e.shiftKey) {
      drag.current = { ...pressed, mode: 'box', index: -1, moving: [], base: loop };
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
      const base = addNote(loop, note, barTicks);
      const index = base.notes.length - 1;
      apply(base);
      looper.preview(layer, base.notes[index]);
      setSelected([index]);
      drag.current = { ...pressed, mode: 'resize', index, moving: [index], base };
    }
  };

  const move = (e: ReactPointerEvent<SVGSVGElement>) => {
    const d = drag.current;
    if (!d) return;
    const here = at(e);
    if (d.mode === 'box') {
      const drawn = {
        from: Math.min(d.tick, here.tick),
        to: Math.max(d.tick, here.tick),
        low: Math.min(d.pitch, here.pitch),
        high: Math.max(d.pitch, here.pitch),
      };
      setBox(drawn);
      setSelected(
        loop.notes.flatMap((n, i) =>
          n.pitch >= drawn.low && n.pitch <= drawn.high && n.tick < drawn.to && n.tick + n.duration > drawn.from ? [i] : [],
        ),
      );
      return;
    }
    const note = d.base.notes[d.index];
    if (d.mode === 'resize') {
      // the end follows the pointer
      apply(resizeNote(d.base, d.index, snap(here.tick - note.tick, grid), grid, barTicks));
      return;
    }
    const ticks = ((e.clientX - d.x) / here.rect.width) * length;
    const rowsMoved = Math.round((e.clientY - d.y) / ROW);
    // the pressed note lands on the grid and the others keep their distance from it
    const next = moveNotes(d.base, d.moving, snap(note.tick + ticks, grid) - note.tick, -rowsMoved, barTicks);
    if (next.notes[d.index].pitch !== layer.notes[d.index]?.pitch) looper.preview(layer, next.notes[d.index]);
    apply(next);
  };

  const release = () => {
    if (!drag.current) return;
    drag.current = null;
    setBox(null);
    // adding a note and drawing out its length is one step
    finish();
  };

  const velocity = chosen.length ? chosen.reduce((sum, i) => sum + loop.notes[i].velocity, 0) / chosen.length : NEW_VELOCITY;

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
            data-tip="Make the loop one bar shorter"
            disabled={loop.bars <= 1}
            onClick={() => commit(setBars(loop, loop.bars - 1, barTicks))}
          >
            −
          </button>
          <span className="roll-bars">
            {loop.bars} {loop.bars === 1 ? 'bar' : 'bars'}
          </span>
          <button
            type="button"
            aria-label="One bar longer"
            data-tip="Make the loop one bar longer"
            onClick={() => commit(setBars(loop, loop.bars + 1, barTicks))}
          >
            +
          </button>
        </div>
        <button type="button" aria-label="Undo" data-tip="Undo the last edit" data-key="⌘Z" disabled={!looper.canRevert} onClick={() => step('revert')}>
          <Icon name="undo" />
        </button>
        <button type="button" aria-label="Redo" data-tip="Redo" data-key="⇧⌘Z" disabled={!looper.canRedo} onClick={() => step('redo')}>
          <Icon name="redo" />
        </button>
        <label className="roll-label roll-velocity" data-tip="How hard the selected notes are played">
          Velocity
          <input
            type="range"
            min={5}
            max={100}
            step={5}
            disabled={!chosen.length}
            value={Math.round(velocity * 100)}
            style={{ '--played': `${velocity * 100}%` } as CSSProperties}
            onChange={(e) => apply(setVelocity(loop, chosen, Number(e.target.value) / 100))}
            onPointerUp={finish}
            onKeyUp={finish}
            onBlur={finish}
          />
          <output>{chosen.length ? Math.round(velocity * 100) : '–'}</output>
        </label>
        <button type="button" disabled={!chosen.length} aria-label={chosen.length > 1 ? `Delete ${chosen.length} notes` : 'Delete note'}
          data-tip={chosen.length > 1 ? `Delete the ${chosen.length} selected notes` : 'Delete the selected note'}
          data-key="Delete"
          onClick={() => remove(chosen)}
        >
          <Icon name="trash" />
        </button>
        <p className="hint">Click to add · drag to move or resize · ⇧-drag to select several · right-click to delete</p>
        <button type="button" aria-label="Close editor" data-tip="Close the note editor" data-key="Esc" onClick={onClose}>
          <Icon name="close" />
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
              if (hit !== null) remove([Number(hit)]);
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
                className={chosen.includes(i) ? 'note selected' : 'note'}
                // a soft note is drawn fainter
                opacity={0.35 + 0.65 * note.velocity}
                x={note.tick}
                y={top - note.pitch}
                width={note.drum ? barTicks / 32 : note.duration}
                height={1}
              />
            ))}
            {box && <rect className="box" x={box.from} y={top - box.high} width={box.to - box.from} height={box.high - box.low + 1} />}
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
