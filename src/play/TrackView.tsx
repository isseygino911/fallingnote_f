import type { CSSProperties } from 'react';
import { useEffect, useRef } from 'react';
import { PAD_COUNT } from './drumKits.ts';
import { LayerDelete, LayerName, LayerPlay, layerClass } from './LoopBar.tsx';
import type { Layer, Looper } from './looper.ts';

/** Bars shown at once; the view turns to the next page when the playhead reaches its end. */
const PAGE_BARS = 16;
/** Fewest pitch rows a lane is drawn with, so a loop of one note is not a full-height bar. */
const MIN_ROWS = 12;

/** One lane: the layer's notes as a little piano roll, once per pass of the loop. */
function Lane({ layer, from, span, barTicks }: { layer: Layer; from: number; span: number; barTicks: number }) {
  const length = layer.bars * barTicks;
  // a stopped layer is drawn as it would play from bar 1
  const origin = layer.from ?? 0;
  const pitches = layer.notes.map((note) => note.pitch);
  const top = layer.drums ? PAD_COUNT - 1 : Math.max(...pitches);
  const rows = layer.drums ? PAD_COUNT : Math.max(MIN_ROWS, top - Math.min(...pitches) + 1);
  const passes = [];
  for (let start = origin + Math.max(0, Math.floor((from - origin) / length)) * length; start < from + span; start += length) {
    passes.push(start - from);
  }
  return (
    <svg className="lane" viewBox={`0 0 ${span} ${rows}`} preserveAspectRatio="none" aria-hidden="true">
      {passes.map((x) => (
        <g key={x}>
          <rect className="pass" x={x} y={0} width={length} height={rows} />
          {layer.notes.map((note, i) => (
            <rect
              key={i}
              className="note"
              x={x + note.tick}
              y={top - note.pitch + (layer.drums ? 0.2 : 0)}
              // a drum hit has no length; it is drawn as a 32nd
              width={layer.drums ? barTicks / 32 : Math.max(note.duration, barTicks / 64)}
              height={layer.drums ? 0.6 : 1}
            />
          ))}
        </g>
      ))}
    </svg>
  );
}

/** Where the transport is, moved every frame rather than on React's beat-by-beat renders. */
function Playhead({ looper, from, span }: { looper: Looper; from: number; span: number }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let frame = 0;
    const move = () => {
      const tick = looper.heardTick();
      const el = ref.current;
      if (el) {
        el.hidden = tick === null || tick < from || tick >= from + span;
        if (tick !== null) el.style.left = `${((tick - from) / span) * 100}%`;
      }
      frame = requestAnimationFrame(move);
    };
    move();
    return () => cancelAnimationFrame(frame);
  }, [looper, from, span]);
  return <div ref={ref} className="playhead" hidden />;
}

/** The loop layers as tracks: a header each, its notes along a bar ruler, and a playhead. */
export function TrackView({ looper }: { looper: Looper }) {
  const { barTicks, beat, layers } = looper;
  // the page of bars the beat being heard is on; the first while stopped or counting in
  const page = beat && !beat.countIn ? Math.floor((beat.bar - 1) / PAGE_BARS) : 0;
  const from = page * PAGE_BARS * barTicks;
  const span = PAGE_BARS * barTicks;
  return (
    <section className="tracks" aria-label="Tracks" style={{ '--bars': PAGE_BARS } as CSSProperties}>
      <div className="track">
        <div className="track-head" />
        <ol className="ruler" aria-label="Bars">
          {Array.from({ length: PAGE_BARS }, (_, i) => (
            <li key={i}>{page * PAGE_BARS + i + 1}</li>
          ))}
        </ol>
      </div>
      {layers.length ? (
        <ul className="track-list">
          {layers.map((layer) => (
            <li key={layer.id} className={layerClass('track', layer) + (looper.audible(layer) ? '' : ' silent')}>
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
              <Lane layer={layer} from={from} span={span} barTicks={barTicks} />
            </li>
          ))}
        </ul>
      ) : (
        <p className="tracks-empty">Press Record and play: each loop you make becomes a track here.</p>
      )}
      <div className="playhead-track">
        <Playhead looper={looper} from={from} span={span} />
      </div>
    </section>
  );
}
