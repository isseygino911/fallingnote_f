import type { CSSProperties, PointerEvent } from 'react';
import { useEffect, useRef, useState } from 'react';
import { PAD_COUNT } from './drumKits.ts';
import { LayerDelete, LayerName, LayerPlay, LayerVolume, layerClass } from './LoopBar.tsx';
import type { Layer, Looper } from './looper.ts';
import { MAX_OCTAVE } from './looper.ts';
import { PianoRoll } from './PianoRoll.tsx';

/** Bars shown at once; the view turns to the next page when the playhead reaches its end. */
const PAGE_BARS = 16;
/** Fewest pitch rows a lane is drawn with, so a loop of one note is not a full-height bar. */
const MIN_ROWS = 12;

/** One lane: the layer's clip as a little piano roll, bar by bar as each bar of the page plays it. */
function Lane({ looper, layer, page }: { looper: Looper; layer: Layer; page: number }) {
  const { barTicks } = looper;
  const pitches = layer.notes.map((note) => note.pitch);
  const top = layer.drums ? PAD_COUNT - 1 : Math.max(...pitches);
  const rows = layer.drums ? PAD_COUNT : Math.max(MIN_ROWS, top - Math.min(...pitches) + 1);
  return (
    <svg className="lane" viewBox={`0 0 ${PAGE_BARS * barTicks} ${rows}`} preserveAspectRatio="none" aria-hidden="true">
      {Array.from({ length: PAGE_BARS }, (_, i) => {
        const bar = page * PAGE_BARS + i;
        const loopBar = looper.loopBar(layer, looper.sourceBar(bar));
        if (loopBar === null) return null;
        const x = i * barTicks - loopBar * barTicks;
        return (
          <g key={i}>
            <rect className="pass" x={i * barTicks} y={0} width={barTicks} height={rows} />
            {loopBar === 0 && <line className="pass-start" x1={i * barTicks} x2={i * barTicks} y1={0} y2={rows} />}
            {layer.notes.map((note, n) =>
              Math.floor(note.tick / barTicks) === loopBar ? (
                <rect
                  key={n}
                  className="note"
                  x={x + note.tick}
                  y={top - note.pitch + (layer.drums ? 0.2 : 0)}
                  // a drum hit has no length; it is drawn as a 32nd
                  width={layer.drums ? barTicks / 32 : Math.max(note.duration, barTicks / 64)}
                  height={layer.drums ? 0.6 : 1}
                />
              ) : null,
            )}
          </g>
        );
      })}
    </svg>
  );
}

/** How far a press may wander and still be a click, px. */
const CLICK_SLOP = 4;
/** How close to a clip's end a press trims it rather than moving it, px. */
const EDGE = 8;

interface ClipDrag {
  mode: 'move' | 'trim';
  x: number;
  /** bars moved, or the bar the clip would end before */
  bars: number;
  moved: boolean;
}

/** Bars from a page's right edge within which the section menu lines up with the section's end instead. */
const MENU_ROOM = 3;

/**
 * Where the section menu sits: above the section, from its first bar on the
 * page, or near the right edge ending with its last; never over the bars next
 * to it, which a ⇧-click may add.
 */
function menuPlace(bars: number[]): CSSProperties {
  const first = Math.min(...bars) % PAGE_BARS;
  if (first < PAGE_BARS - MENU_ROOM) return { left: `${(first / PAGE_BARS) * 100}%` };
  const last = (Math.max(...bars) % PAGE_BARS) + 1;
  return { right: `${((PAGE_BARS - last) / PAGE_BARS) * 100}%` };
}

/**
 * A track's lane as one control: click a bar of its clip to select it (⇧ or ⌘
 * for more) with a menu to copy, delete or edit the section, click empty space
 * to start Play there, drag the clip to move it, drag its end to trim it.
 */
function LaneControl({
  looper,
  layer,
  page,
  editing,
  section,
  onSection,
  onEdit,
}: {
  looper: Looper;
  layer: Layer;
  page: number;
  editing: boolean;
  /** the selected timeline bars of this track's clip */
  section: number[];
  /** sets the selected bars; none clears the section */
  onSection: (bars: number[]) => void;
  onEdit: () => void;
}) {
  const [drag, setDrag] = useState<ClipDrag | null>(null);
  const clipEnd = looper.timelineBar(looper.clipEnd(layer));
  const barAt = (e: PointerEvent<HTMLElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    return { box, bar: ((e.clientX - box.left) / box.width) * PAGE_BARS };
  };
  const press = (e: PointerEvent<HTMLButtonElement>) => {
    if (e.button !== 0) return;
    const { box } = barAt(e);
    const edge = box.left + ((clipEnd - page * PAGE_BARS) / PAGE_BARS) * box.width;
    const mode = Math.abs(e.clientX - edge) <= EDGE ? 'trim' : 'move';
    e.currentTarget.setPointerCapture(e.pointerId);
    setDrag({ mode, x: e.clientX, bars: mode === 'trim' ? clipEnd : 0, moved: false });
  };
  const move = (e: PointerEvent<HTMLButtonElement>) => {
    if (!drag) return;
    const { box, bar } = barAt(e);
    const moved = drag.moved || Math.abs(e.clientX - drag.x) > CLICK_SLOP;
    const bars =
      drag.mode === 'trim'
        ? Math.max(1, Math.round(bar) + page * PAGE_BARS)
        : Math.round(((e.clientX - drag.x) / box.width) * PAGE_BARS);
    if (moved !== drag.moved || bars !== drag.bars) setDrag({ ...drag, moved, bars });
  };
  const release = (e: PointerEvent<HTMLButtonElement>) => {
    if (!drag) return;
    setDrag(null);
    if (drag.moved) {
      // the section's bars move or go with the clip
      onSection([]);
      if (drag.mode === 'move') looper.moveClip(layer.id, drag.bars);
      else looper.setClipEnd(layer.id, drag.bars);
      return;
    }
    const bar = page * PAGE_BARS + Math.floor(barAt(e).bar);
    // a click on the clip selects that bar; one on empty space starts Play there
    if (looper.loopBar(layer, looper.sourceBar(bar)) === null) {
      onSection([]);
      looper.setStart(bar);
    } else if (e.shiftKey || e.metaKey || e.ctrlKey) {
      onSection(section.includes(bar) ? section.filter((b) => b !== bar) : [...section, bar]);
    } else onSection(section.length === 1 && section[0] === bar ? [] : [bar]);
  };
  const shift = drag?.moved && drag.mode === 'move' ? drag.bars : 0;
  const shown = section.filter((bar) => Math.floor(bar / PAGE_BARS) === page);
  const span = section.length ? { from: Math.min(...section), to: Math.max(...section) + 1 } : null;
  const size = span ? span.to - span.from : 0;
  return (
    <div className="lane-cell">
      <button
        type="button"
        className={drag?.moved ? 'lane-button dragging' : 'lane-button'}
        aria-label={`Edit ${layer.name}`}
        aria-pressed={editing}
        // pointer presses are handled above; this is the keyboard's Enter or Space
        onClick={(e) => e.detail === 0 && onEdit()}
        onPointerDown={press}
        onPointerMove={move}
        onPointerUp={release}
        onPointerCancel={() => setDrag(null)}
      >
        <div className="lane-shift" style={{ transform: `translateX(${(shift / PAGE_BARS) * 100}%)` }}>
          <Lane looper={looper} layer={layer} page={page} />
        </div>
        {shown.map((bar) => (
          <div key={bar} className="section-bar" style={{ left: `${((bar % PAGE_BARS) / PAGE_BARS) * 100}%` }} />
        ))}
        {drag?.moved && drag.mode === 'trim' && (
          <div className="trim-mark" style={{ left: `${((drag.bars - page * PAGE_BARS) / PAGE_BARS) * 100}%` }} />
        )}
      </button>
      {span && shown.length > 0 && (
        <div
          className="section-menu"
          role="group"
          aria-label={`${size === 1 ? `Bar ${span.to}` : `Bars ${span.from + 1}–${span.to}`} of ${layer.name}`}
          style={menuPlace(shown)}
        >
          <button
            type="button"
            title={size === 1 ? 'Copy this bar into the next one' : `Copy these ${size} bars right after them`}
            onClick={() => {
              looper.duplicate(layer.id, span);
              // the copy is the section now, so Copy again lays down the next one
              onSection(Array.from({ length: size }, (_, i) => span.to + i));
            }}
          >
            Copy
          </button>
          <button
            type="button"
            title={size === 1 ? "Delete this bar's notes" : `Delete the notes in these ${size} bars`}
            onClick={() => {
              looper.deleteSection(layer.id, span);
              onSection([]);
            }}
          >
            Delete
          </button>
          <button
            type="button"
            onClick={() => {
              onSection([]);
              onEdit();
            }}
          >
            Edit notes
          </button>
        </div>
      )}
    </div>
  );
}

/**
 * Where the transport is, moved every frame rather than on React's beat-by-beat
 * renders. `at` places a tick across the area, 0–1; null hides it.
 */
export function Playhead({ looper, at }: { looper: Looper; at: (tick: number) => number | null }) {
  const ref = useRef<HTMLDivElement>(null);
  const place = useRef(at);
  place.current = at;
  useEffect(() => {
    let frame = 0;
    const move = () => {
      const tick = looper.heardTick();
      const x = tick === null ? null : place.current(tick);
      const el = ref.current;
      if (el) {
        el.hidden = x === null;
        if (x !== null) el.style.left = `${x * 100}%`;
      }
      frame = requestAnimationFrame(move);
    };
    move();
    return () => cancelAnimationFrame(frame);
  }, [looper]);
  return <div ref={ref} className="playhead" hidden />;
}

/** An octave shift signed in notes: +8 is an octave up. */
const octaveLabel = (octave: number) => (octave ? `${octave < 0 ? '−' : '+'}${8 * Math.abs(octave)}` : '0');

/** A layer's octave, signed in notes (+8 is an octave up), stepped by − and +. */
function OctaveStep({ looper, layer }: { looper: Looper; layer: Layer }) {
  const { octave } = layer;
  return (
    <div className="octave-step" role="group" aria-label={`${layer.name} octave`}>
      <button
        type="button"
        aria-label="Octave down"
        title="Play an octave lower"
        disabled={octave === -MAX_OCTAVE}
        onClick={() => looper.shiftOctave(layer.id, -1)}
      >
        −
      </button>
      <output className={octave ? 'shifted' : undefined}>{octaveLabel(octave)}</output>
      <button
        type="button"
        aria-label="Octave up"
        title="Play an octave higher"
        disabled={octave === MAX_OCTAVE}
        onClick={() => looper.shiftOctave(layer.id, 1)}
      >
        +
      </button>
    </div>
  );
}

/**
 * A piano track's Ped and octave, tucked in a popup behind one button. The
 * button names whichever of them are on, or shows ⋯ when neither is. Drum
 * tracks have neither, so only a gap that keeps the columns lined up.
 */
function TrackOptions({ looper, layer }: { looper: Looper; layer: Layer }) {
  const anchor = useRef<HTMLButtonElement>(null);
  const [place, setPlace] = useState<CSSProperties>();
  if (layer.drums) return <span className="track-options" aria-hidden="true" />;
  const id = `track-options-${layer.id}`;
  const on = [layer.pedal && 'Ped', layer.octave && octaveLabel(layer.octave)].filter(Boolean);
  return (
    <>
      <button
        ref={anchor}
        type="button"
        className={['track-options', on.length > 0 && 'on'].filter(Boolean).join(' ')}
        popoverTarget={id}
        aria-label={`${layer.name} options`}
        title="Sustain pedal and octave"
      >
        {on.length ? on.join(' ') : '⋯'}
      </button>
      <div
        id={id}
        popover="auto"
        className="track-options-menu"
        style={place}
        onToggle={(e) => {
          if (e.newState !== 'open' || !anchor.current) return;
          const { bottom, left } = anchor.current.getBoundingClientRect();
          setPlace({ top: bottom + 4, left });
        }}
      >
        <button
          type="button"
          className="toggle"
          aria-pressed={layer.pedal}
          aria-label={`Sustain pedal for ${layer.name}`}
          title="Sustain pedal: notes ring on to the end of the bar"
          onClick={() => looper.togglePedal(layer.id)}
        >
          Ped
        </button>
        <OctaveStep looper={looper} layer={layer} />
      </div>
    </>
  );
}

/**
 * The loop layers as tracks: a header each, its notes along a bar ruler, and a
 * playhead. Click a lane to edit its notes; click bar numbers (⇧ or ⌘ for more
 * than one) to delete those bars from the timeline.
 */
export function TrackView({ looper, pads }: { looper: Looper; pads: string[] }) {
  const { barTicks, beat, layers } = looper;
  const [editing, setEditing] = useState<number | null>(null);
  /** the bars selected on one track's lane, to copy */
  const [section, setSection] = useState<{ id: number; bars: number[] } | null>(null);
  /** timeline bars, from 0 */
  const [selected, setSelected] = useState<number[]>([]);
  const edited = layers.find((layer) => layer.id === editing);
  // the page of bars the beat being heard is on; the first while stopped or counting in
  const page = beat && !beat.countIn ? Math.floor((beat.bar - 1) / PAGE_BARS) : 0;
  const from = page * PAGE_BARS * barTicks;
  const span = PAGE_BARS * barTicks;
  const select = (bar: number, more: boolean) => {
    if (more) setSelected(selected.includes(bar) ? selected.filter((b) => b !== bar) : [...selected, bar]);
    else setSelected(selected.length === 1 && selected[0] === bar ? [] : [bar]);
  };
  const deleteSelected = () => {
    looper.deleteBars(selected);
    setSelected([]);
  };
  const { startBar, region, songEnd } = looper;
  const first = Math.min(...selected);
  // the selected bars as one span, to go round
  const picked = selected.length ? { from: first, to: Math.max(...selected) + 1 } : null;
  const looping = !!region && !!picked && region.from === picked.from && region.to === picked.to;
  return (
    <>
      <section className="tracks" aria-label="Tracks" style={{ '--bars': PAGE_BARS } as CSSProperties}>
        <div className="track">
          <div className="track-head">
            <button
              type="button"
              disabled={!looper.canRevert}
              title="Undo the last delete, move, trim or copy"
              onClick={() => looper.revert()}
            >
              Revert
            </button>
            {picked && (
              <>
                <button
                  type="button"
                  className="toggle"
                  aria-pressed={looping}
                  title={looping ? 'Go round the whole song again' : 'Go round only the selected bars'}
                  onClick={() => looper.setRegion(looping ? null : picked)}
                >
                  Loop
                </button>
                <button type="button" title="Start Play here" onClick={() => looper.setStart(first)}>
                  Start here
                </button>
              </>
            )}
            {region && !picked && (
              <button type="button" title="Go round the whole song again" onClick={() => looper.setRegion(null)}>
                Loop {region.from + 1}–{region.to} ×
              </button>
            )}
          </div>
          <ol className="ruler" aria-label="Bars">
            {Array.from({ length: PAGE_BARS }, (_, i) => {
              const bar = page * PAGE_BARS + i;
              return (
                <li
                  key={i}
                  className={[
                    bar === startBar && 'start',
                    region && bar >= region.from && bar < region.to && 'in-region',
                    songEnd !== null && bar >= songEnd && 'past-end',
                  ]
                    .filter(Boolean)
                    .join(' ')}
                >
                  <button
                    type="button"
                    aria-pressed={selected.includes(bar)}
                    title={
                      bar === startBar
                        ? 'Play starts here. Select this bar; ⇧ or ⌘ to select more'
                        : 'Select this bar; ⇧ or ⌘ to select more'
                    }
                    onClick={(e) => select(bar, e.shiftKey || e.metaKey || e.ctrlKey)}
                  >
                    {bar + 1}
                  </button>
                </li>
              );
            })}
          </ol>
        </div>
        {layers.length ? (
          <ul className="track-list">
            {layers.map((layer) => (
              <li
                key={layer.id}
                className={[layerClass('track', layer), !looper.audible(layer) && 'silent', layer === edited && 'editing']
                  .filter(Boolean)
                  .join(' ')}
              >
                <div className="track-head">
                  <LayerPlay looper={looper} layer={layer} />
                  <LayerName looper={looper} layer={layer} />
                  <button
                    type="button"
                    className="toggle"
                    aria-pressed={layer.muted}
                    aria-label={`Mute ${layer.name}`}
                    title="Mute"
                    onClick={() => looper.toggleMute(layer.id)}
                  >
                    M
                  </button>
                  <button
                    type="button"
                    className="toggle"
                    aria-pressed={layer.solo}
                    aria-label={`Solo ${layer.name}`}
                    title="Solo"
                    onClick={() => looper.toggleSolo(layer.id)}
                  >
                    S
                  </button>
                  <LayerVolume looper={looper} layer={layer} />
                  <TrackOptions looper={looper} layer={layer} />
                  <LayerDelete looper={looper} layer={layer} />
                </div>
                <LaneControl
                  looper={looper}
                  layer={layer}
                  page={page}
                  editing={layer === edited}
                  section={
                    section?.id === layer.id
                      ? section.bars.filter((bar) => looper.loopBar(layer, looper.sourceBar(bar)) !== null)
                      : []
                  }
                  onSection={(bars) => setSection(bars.length ? { id: layer.id, bars } : null)}
                  onEdit={() => setEditing(layer === edited ? null : layer.id)}
                />
              </li>
            ))}
          </ul>
        ) : (
          <p className="tracks-empty">Press Record and play: each loop you make becomes a track here.</p>
        )}
        <div className="bar-marks">
          {selected
            .filter((bar) => Math.floor(bar / PAGE_BARS) === page)
            .map((bar) => (
              <div key={bar} className="bar-mark" style={{ left: `${((bar % PAGE_BARS) / PAGE_BARS) * 100}%` }}>
                <button
                  type="button"
                  className="bar-delete"
                  aria-label={selected.length === 1 ? `Delete bar ${bar + 1}` : `Delete ${selected.length} bars`}
                  title={selected.length === 1 ? 'Delete this bar' : `Delete the ${selected.length} selected bars`}
                  onClick={deleteSelected}
                >
                  ×
                </button>
              </div>
            ))}
        </div>
        <div className="playhead-track">
          <Playhead looper={looper} at={(tick) => (tick >= from && tick < from + span ? (tick - from) / span : null)} />
        </div>
      </section>
      {edited && <PianoRoll key={edited.id} looper={looper} layer={edited} pads={pads} onClose={() => setEditing(null)} />}
    </>
  );
}
