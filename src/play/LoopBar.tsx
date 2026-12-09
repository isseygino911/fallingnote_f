import type { CSSProperties } from 'react';
import { useEffect, useState } from 'react';
import type { Instruments } from '../clock/instruments.ts';
import { isTyping } from './DrumPanel.tsx';
import type { Layer, Looper } from './looper.ts';
import { MAX_BPM, MIN_BPM } from './looper.ts';
import type { Quantize, TimeSignature } from './loops.ts';
import { QUANTIZE, TIME_SIGNATURES } from './loops.ts';
import { SoundSelect } from './SoundSelect.tsx';

/** The tempo as a number field between − and +; what is typed applies on Enter or leaving the field. */
function Tempo({ looper }: { looper: Looper }) {
  const [draft, setDraft] = useState<string | null>(null);
  const commit = () => {
    const bpm = Number(draft);
    if (draft !== null && draft.trim() && Number.isFinite(bpm)) looper.setBpm(bpm);
    setDraft(null);
  };
  return (
    <div className="tempo" role="group" aria-label="Tempo">
      <button type="button" aria-label="Slower" title="Slower" onClick={() => looper.setBpm(looper.bpm - 1)}>
        −
      </button>
      <input
        type="number"
        inputMode="numeric"
        min={MIN_BPM}
        max={MAX_BPM}
        aria-label="Tempo in BPM"
        value={draft ?? looper.bpm}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => e.key === 'Enter' && commit()}
      />
      <button type="button" aria-label="Faster" title="Faster" onClick={() => looper.setBpm(looper.bpm + 1)}>
        +
      </button>
    </div>
  );
}

/** Stops the layer at once, or starts it at the next bar line. */
export function LayerPlay({ looper, layer }: { looper: Looper; layer: Layer }) {
  return (
    <button
      type="button"
      className="layer-play"
      aria-label={`${layer.playing ? 'Stop' : 'Play'} ${layer.name}`}
      title={layer.playing ? 'Stop this track' : 'Play this track'}
      onClick={() => looper.toggleLayer(layer.id)}
    >
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d={layer.playing ? 'M6 6h12v12H6z' : 'M8 5l11 7-11 7z'} />
      </svg>
    </button>
  );
}

/** The layer's name with how long it is; click to rename. */
export function LayerName({ looper, layer }: { looper: Looper; layer: Layer }) {
  const [editing, setEditing] = useState(false);
  const bars = `${layer.bars} ${layer.bars === 1 ? 'bar' : 'bars'}`;
  return editing ? (
    <input
      type="text"
      aria-label="Layer name"
      defaultValue={layer.name}
      autoFocus
      onBlur={(e) => {
        looper.renameLayer(layer.id, e.target.value);
        setEditing(false);
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') e.currentTarget.blur();
        if (e.key === 'Escape') setEditing(false);
      }}
    />
  ) : (
    <button type="button" className="layer-name" title="Rename" onClick={() => setEditing(true)}>
      <span className="layer-title">{layer.name}</span>
      <span className="layer-bars">{bars}</span>
    </button>
  );
}

export function LayerDelete({ looper, layer }: { looper: Looper; layer: Layer }) {
  return (
    <button type="button" className="layer-delete" aria-label={`Delete ${layer.name}`} title="Delete this track" onClick={() => looper.deleteLayer(layer.id)}>
      ×
    </button>
  );
}

/** M: silences the layer without stopping it. */
export function LayerMute({ looper, layer }: { looper: Looper; layer: Layer }) {
  return (
    <button
      type="button"
      className="toggle mute"
      aria-pressed={layer.muted}
      aria-label={`Mute ${layer.name}`}
      title="Mute this track"
      onClick={() => looper.toggleMute(layer.id)}
    >
      M
    </button>
  );
}

/** S: only soloed layers sound while any is soloed. */
export function LayerSolo({ looper, layer }: { looper: Looper; layer: Layer }) {
  return (
    <button
      type="button"
      className="toggle solo"
      aria-pressed={layer.solo}
      aria-label={`Solo ${layer.name}`}
      title="Solo: hear only this track"
      onClick={() => looper.toggleSolo(layer.id)}
    >
      S
    </button>
  );
}

/** A level, 0–1, on a slider of 0–100%. */
export function Fader({ value, label, onChange }: { value: number; label: string; onChange: (value: number) => void }) {
  const percent = Math.round(value * 100);
  return (
    <input
      type="range"
      className="layer-volume"
      min={0}
      max={100}
      step={5}
      value={percent}
      aria-label={label}
      title={`Volume ${percent}%`}
      style={{ '--played': `${percent}%` } as CSSProperties}
      onChange={(e) => onChange(Number(e.target.value) / 100)}
    />
  );
}

/** How loud the layer plays. */
export function LayerVolume({ looper, layer }: { looper: Looper; layer: Layer }) {
  return <Fader value={layer.volume} label={`${layer.name} volume`} onChange={(volume) => looper.setVolume(layer.id, volume)} />;
}

/** What the layer's notes play as; none for a drum track, whose pads choose their own. */
export function LayerSound({ looper, layer, instruments }: { looper: Looper; layer: Layer; instruments: Instruments }) {
  if (layer.drums) return null;
  return (
    <SoundSelect
      value={layer.sound}
      label={`${layer.name} sound`}
      instruments={instruments}
      onChange={(sound) => looper.setSound(layer.id, sound)}
    />
  );
}

/** The colours tracks take in turn; a track keeps its own in the lanes and in the note editor. */
const TRACK_COLORS = ['#4cc38a', '#5aa9f0', '#f2b54d', '#e879a6', '#b08cff', '#4fd1c5', '#f08a5d', '#c3d55b'];

/** The layer's colour, as the `--track` the styles draw its clips and notes in. */
export const trackColor = (layer: Layer) => ({ '--track': TRACK_COLORS[layer.id % TRACK_COLORS.length] }) as CSSProperties;

export const layerClass = (base: string, layer: Layer) =>
  [base, layer.playing && 'playing', layer.drums && 'drum-loop'].filter(Boolean).join(' ');

function LayerChip({ looper, layer, instruments }: { looper: Looper; layer: Layer; instruments: Instruments }) {
  return (
    <li className={layerClass('layer', layer)} style={trackColor(layer)}>
      <LayerPlay looper={looper} layer={layer} />
      <LayerName looper={looper} layer={layer} />
      <LayerSound looper={looper} layer={layer} instruments={instruments} />
      <LayerVolume looper={looper} layer={layer} />
      <LayerDelete looper={looper} layer={layer} />
    </li>
  );
}

const RECORD_LABEL = { off: 'Record', 'count-in': 'Cancel', recording: 'Done' };
const RECORD_HINT = {
  off: 'Record a new track from your keyboard or the drum pads',
  'count-in': 'Cancel the recording before it starts',
  recording: 'Finish: what you played becomes a track',
};

/** The toolbar's transport (record, play, stop), its display (position, tempo, meter, quantize) and the click toggles. */
export function LoopControls({ looper }: { looper: Looper }) {
  const { beat, recording, layers, region } = looper;
  const waiting = beat?.countIn;
  const looping = looper.repeat || region !== null;
  // Space plays and stops, as in any studio; a focused button or the sheet, which plays itself, keeps its own Space
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== ' ' || e.repeat || e.metaKey || e.ctrlKey || e.altKey) return;
      if (!(e.target instanceof HTMLElement) || isTyping(e.target) || e.target.closest('button, #sheet-panel')) return;
      e.preventDefault();
      if (looper.beat || looper.recording !== 'off') looper.stopAll();
      else looper.playAll();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [looper]);
  return (
    <>
      <div className="transport" role="group" aria-label="Transport">
        <button
          type="button"
          className={beat && recording === 'off' ? 'play on' : 'play'}
          aria-label="Play all"
          title="Play every track from the start marker (Space)"
          disabled={!layers.length}
          onClick={() => looper.playAll()}
        >
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M8 5l11 7-11 7z" />
          </svg>
        </button>
        <button
          type="button"
          aria-label="Stop all"
          title="Stop (Space)"
          disabled={!beat && recording === 'off'}
          onClick={() => looper.stopAll()}
        >
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M6 6h12v12H6z" />
          </svg>
        </button>
        <button
          type="button"
          className={recording === 'off' ? 'record' : `record on ${recording}`}
          title={RECORD_HINT[recording]}
          onClick={() => (recording === 'off' ? looper.record() : looper.done())}
        >
          <span className="record-dot" aria-hidden="true" />
          {RECORD_LABEL[recording]}
        </button>
        <button
          type="button"
          className="repeat"
          aria-label="Loop"
          aria-pressed={looping}
          title={
            region
              ? `Looping bars ${region.from + 1}–${region.to}; click to stop looping`
              : "Loop: at the song's end, play every bar again from bar 1. Select bars in the ruler to loop only those"
          }
          onClick={() => {
            if (region) looper.setRegion(null);
            looper.setRepeat(!looping);
          }}
        >
          <svg className="line-icon" viewBox="0 0 24 24" aria-hidden="true">
            <path d="M17 2l4 4-4 4M3 11v-1a4 4 0 0 1 4-4h14M7 22l-4-4 4-4M21 13v1a4 4 0 0 1-4 4H3" />
          </svg>
        </button>
      </div>
      <div className="lcd" role="group" aria-label="Timing">
        <div className="lcd-cell position" aria-hidden="true">
          <span
            // remounted on every beat so its pulse plays again
            key={beat ? `${beat.bar}.${beat.beat}` : 'stopped'}
            className={beat ? (beat.beat === 1 ? 'beat-counter downbeat' : 'beat-counter') : 'beat-counter stopped'}
          >
            {beat ? (waiting ? (beat.left ?? '···') : `${beat.bar}.${beat.beat}`) : '1.1'}
          </span>
          <span className="lcd-label">{waiting ? (beat.left ? 'Count-in' : 'Wait') : 'Bar · Beat'}</span>
        </div>
        <div className="lcd-cell">
          <Tempo looper={looper} />
          <span className="lcd-label">Tempo</span>
        </div>
        <label className="lcd-cell">
          <select
            aria-label="Time signature"
            value={looper.signature}
            disabled={looper.signatureLocked}
            title={looper.signatureLocked ? 'Delete every track to change the time signature' : 'Time signature'}
            onChange={(e) => looper.setSignature(e.target.value as TimeSignature)}
          >
            {TIME_SIGNATURES.map((signature) => (
              <option key={signature}>{signature}</option>
            ))}
          </select>
          <span className="lcd-label">Time</span>
        </label>
        <label className="lcd-cell">
          <select
            aria-label="Quantize"
            title="Quantize: what you record snaps to this grid"
            value={looper.quantize}
            onChange={(e) => looper.setQuantize(e.target.value as Quantize)}
          >
            {QUANTIZE.map((quantize) => (
              <option key={quantize}>{quantize}</option>
            ))}
          </select>
          <span className="lcd-label">Quantize</span>
        </label>
      </div>
      <div className="group clicks" role="group" aria-label="Clicks">
        <button
          type="button"
          className="toggle"
          aria-pressed={looper.metronome}
          title="Metronome: a click on every beat"
          onClick={() => looper.setMetronome(!looper.metronome)}
        >
          <svg className="line-icon" viewBox="0 0 24 24" aria-hidden="true">
            <path d="M9 3h6l4 18H5zM12 15l5-9M7.5 15h9" />
          </svg>
          Metronome
        </button>
        <button
          type="button"
          className="toggle"
          aria-pressed={looper.countIn}
          title="Count-in: a bar of clicks before recording starts"
          onClick={() => looper.setCountIn(!looper.countIn)}
        >
          Count-in
        </button>
      </div>
    </>
  );
}

/** The recorded layers, a row of chips below the toolbar once there is one. */
export function LoopLayers({ looper, instruments }: { looper: Looper; instruments: Instruments }) {
  if (!looper.layers.length) return null;
  return (
    <ul className="layers" aria-label="Loop layers">
      {looper.layers.map((layer) => (
        <LayerChip key={layer.id} looper={looper} layer={layer} instruments={instruments} />
      ))}
    </ul>
  );
}
