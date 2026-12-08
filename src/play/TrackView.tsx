import type { CSSProperties } from 'react';
import { useEffect, useRef, useState } from 'react';
import { PAD_COUNT } from './drumKits.ts';
import { LayerDelete, LayerName, LayerPlay, layerClass } from './LoopBar.tsx';
import type { Layer, Looper } from './looper.ts';
import { PianoRoll } from './PianoRoll.tsx';

/** Bars shown at once; the view turns to the next page when the playhead reaches its end. */
const PAGE_BARS = 16;
/** Fewest pitch rows a lane is drawn with, so a loop of one note is not a full-height bar. */
const MIN_ROWS = 12;

/** One lane: the layer's notes as a little piano roll, bar by bar as each bar of the page plays it. */
function Lane({ looper, layer, page }: { looper: Looper; layer: Layer; page: number }) {
  const { barTicks } = looper;
  const pitches = layer.notes.map((note) => note.pitch);
  const top = layer.drums ? PAD_COUNT - 1 : Math.max(...pitches);
  const rows = layer.drums ? PAD_COUNT : Math.max(MIN_ROWS, top - Math.min(...pitches) + 1);
  return (
    <svg className="lane" viewBox={`0 0 ${PAGE_BARS * barTicks} ${rows}`} preserveAspectRatio="none" aria-hidden="true">
      {Array.from({ length: PAGE_BARS }, (_, i) => {
        // a stopped layer is drawn as it would play from bar 1
        const loopBar = looper.loopBar(layer, looper.sourceBar(page * PAGE_BARS + i));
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
  return (
    <>
      <section className="tracks" aria-label="Tracks" style={{ '--bars': PAGE_BARS } as CSSProperties}>
        <div className="track">
          <div className="track-head">
            <button
              type="button"
              disabled={!looper.canRevert}
              title="Put back the bars last deleted"
              onClick={() => looper.revert()}
            >
              Revert
            </button>
          </div>
          <ol className="ruler" aria-label="Bars">
            {Array.from({ length: PAGE_BARS }, (_, i) => {
              const bar = page * PAGE_BARS + i;
              return (
                <li key={i}>
                  <button
                    type="button"
                    aria-pressed={selected.includes(bar)}
                    title="Select this bar; ⇧ or ⌘ to select more"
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
                  <LayerDelete looper={looper} layer={layer} />
                </div>
                <button
                  type="button"
                  className="lane-button"
                  aria-label={`Edit ${layer.name}`}
                  aria-pressed={layer === edited}
                  onClick={() => setEditing(layer === edited ? null : layer.id)}
                >
                  <Lane looper={looper} layer={layer} page={page} />
                </button>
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
