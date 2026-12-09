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
function Lane({ looper, layer, page, end }: { looper: Looper; layer: Layer; page: number; end: number | null }) {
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
        // past the song's end the clip goes on only while a recording runs
        return (
          <g key={i} className={end !== null && bar >= end ? 'beyond' : undefined}>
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

/**
 * A track's lane as one control: click its clip to edit the notes, click empty
 * space to start Play there, drag the clip to move it, drag its end to trim it.
 */
function LaneControl({
  looper,
  layer,
  page,
  editing,
  onEdit,
}: {
  looper: Looper;
  layer: Layer;
  page: number;
  editing: boolean;
  onEdit: () => void;
}) {
  const [drag, setDrag] = useState<ClipDrag | null>(null);
  const songEnd = looper.songEnd;
  // where the clip ends on the timeline: trimmed, after one pass, or, when it repeats with no trim, on and
  // on past the song's end, its edge there to drag in
  const own = looper.clipEnd(layer);
  const endless = own === null;
  const clipEnd = endless ? songEnd : looper.timelineBar(own);
  const barAt = (e: PointerEvent<HTMLElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    return { box, bar: ((e.clientX - box.left) / box.width) * PAGE_BARS };
  };
  const press = (e: PointerEvent<HTMLButtonElement>) => {
    if (e.button !== 0) return;
    const { box } = barAt(e);
    const edge = clipEnd === null ? null : box.left + ((clipEnd - page * PAGE_BARS) / PAGE_BARS) * box.width;
    const mode = edge !== null && Math.abs(e.clientX - edge) <= EDGE ? 'trim' : 'move';
    e.currentTarget.setPointerCapture(e.pointerId);
    setDrag({ mode, x: e.clientX, bars: mode === 'trim' ? (clipEnd ?? 0) : 0, moved: false });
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
      if (drag.mode === 'move') looper.moveClip(layer.id, drag.bars);
      else looper.setClipEnd(layer.id, drag.bars);
      return;
    }
    const bar = page * PAGE_BARS + Math.floor(barAt(e).bar);
    // a click on the clip edits it; one on empty space starts Play there
    if (looper.loopBar(layer, looper.sourceBar(bar)) !== null && (endless || songEnd === null || bar < songEnd)) onEdit();
    else looper.setStart(bar);
  };
  const shift = drag?.moved && drag.mode === 'move' ? drag.bars : 0;
  return (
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
        <Lane looper={looper} layer={layer} page={page} end={endless ? null : songEnd} />
      </div>
      {drag?.moved && drag.mode === 'trim' && (
        <div className="trim-mark" style={{ left: `${((drag.bars - page * PAGE_BARS) / PAGE_BARS) * 100}%` }} />
      )}
    </button>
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
      <output className={octave ? 'shifted' : undefined}>
        {octave ? `${octave < 0 ? '−' : '+'}${8 * Math.abs(octave)}` : '0'}
      </output>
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
 * The loop layers as tracks: a header each, its notes along a bar ruler, and a
 * playhead. Click a lane to edit its notes; click bar numbers (⇧ or ⌘ for more
 * than one) to delete those bars from the timeline.
 */
export function TrackView({ looper, pads }: { looper: Looper; pads: string[] }) {
  const { barTicks, beat, layers } = looper;
  const [editing, setEditing] = useState<number | null>(null);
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
              title="Undo the last delete, move or trim"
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
                  <button
                    type="button"
                    className="toggle"
                    aria-pressed={layer.repeat}
                    aria-label={`Repeat ${layer.name}`}
                    title={layer.repeat ? 'Repeats to the end of the song' : 'Plays once; press to repeat to the end of the song'}
                    onClick={() => looper.toggleRepeat(layer.id)}
                  >
                    Rep
                  </button>
                  <LayerVolume looper={looper} layer={layer} />
                  {!layer.drums && (
                    <>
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
                    </>
                  )}
                  <LayerDelete looper={looper} layer={layer} />
                </div>
                <LaneControl
                  looper={looper}
                  layer={layer}
                  page={page}
                  editing={layer === edited}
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
