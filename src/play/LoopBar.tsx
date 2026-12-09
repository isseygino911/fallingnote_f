import { useState } from 'react';
import type { Instruments } from '../clock/instruments.ts';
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
    <div className="group" role="group" aria-label="Tempo">
      <button type="button" aria-label="Slower" onClick={() => looper.setBpm(looper.bpm - 1)}>
        −
      </button>
      <label className="tempo">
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
        BPM
      </label>
      <button type="button" aria-label="Faster" onClick={() => looper.setBpm(looper.bpm + 1)}>
        +
      </button>
    </div>
  );
}

/** A layer: its name (click to rename), how long it is, play or stop, delete. */
/** Stops the layer at once, or starts it at the next bar line. */
export function LayerPlay({ looper, layer }: { looper: Looper; layer: Layer }) {
  return (
    <button
      type="button"
      className="layer-play"
      aria-label={`${layer.playing ? 'Stop' : 'Play'} ${layer.name}`}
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
    <button type="button" aria-label={`Delete ${layer.name}`} onClick={() => looper.deleteLayer(layer.id)}>
      ×
    </button>
  );
}

/** How loud the layer plays, 0–100%. */
export function LayerVolume({ looper, layer }: { looper: Looper; layer: Layer }) {
  const percent = Math.round(layer.volume * 100);
  return (
    <input
      type="range"
      className="layer-volume"
      min={0}
      max={100}
      step={5}
      value={percent}
      aria-label={`${layer.name} volume`}
      title={`Volume ${percent}%`}
      onChange={(e) => looper.setVolume(layer.id, Number(e.target.value) / 100)}
    />
  );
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

export const layerClass = (base: string, layer: Layer) =>
  [base, layer.playing && 'playing', layer.drums && 'drum-loop'].filter(Boolean).join(' ');

function LayerChip({ looper, layer, instruments }: { looper: Looper; layer: Layer; instruments: Instruments }) {
  return (
    <li className={layerClass('layer', layer)}>
      <LayerPlay looper={looper} layer={layer} />
      <LayerName looper={looper} layer={layer} />
      <LayerSound looper={looper} layer={layer} instruments={instruments} />
      <LayerVolume looper={looper} layer={layer} />
      <LayerDelete looper={looper} layer={layer} />
    </li>
  );
}

const RECORD_LABEL = { off: 'Record', 'count-in': 'Cancel', recording: 'Done' };

/** The toolbar's transport zone (record, play, stop, where the beat is) and timing zone (tempo, meter, quantize, clicks). */
export function LoopControls({ looper }: { looper: Looper }) {
  const { beat, recording, layers } = looper;
  return (
    <>
      <div className="zone" role="group" aria-label="Transport">
        <button
          type="button"
          className={recording === 'off' ? 'record' : 'record danger'}
          onClick={() => (recording === 'off' ? looper.record() : looper.done())}
        >
          <span className="record-dot" aria-hidden="true" />
          {RECORD_LABEL[recording]}
        </button>
        <button type="button" aria-label="Play all" title="Play all" disabled={!layers.length} onClick={() => looper.playAll()}>
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M8 5l11 7-11 7z" />
          </svg>
        </button>
        <button
          type="button"
          aria-label="Stop all"
          title="Stop all"
          disabled={!beat && recording === 'off'}
          onClick={() => looper.stopAll()}
        >
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M6 6h12v12H6z" />
          </svg>
        </button>
        <span
          // remounted on every beat so its pulse plays again
          key={beat ? `${beat.bar}.${beat.beat}` : 'stopped'}
          className={beat ? (beat.beat === 1 ? 'beat-counter downbeat' : 'beat-counter') : 'beat-counter stopped'}
          aria-hidden="true"
        >
          {beat ? (beat.countIn ? (beat.left ? `Count-in ${beat.left}` : 'Wait') : `${beat.bar}.${beat.beat}`) : '–.–'}
        </span>
      </div>
      <div className="zone" role="group" aria-label="Timing">
        <Tempo looper={looper} />
        <select
          aria-label="Time signature"
          value={looper.signature}
          disabled={looper.signatureLocked}
          title={looper.signatureLocked ? 'Delete every layer to change the time signature' : 'Time signature'}
          onChange={(e) => looper.setSignature(e.target.value as TimeSignature)}
        >
          {TIME_SIGNATURES.map((signature) => (
            <option key={signature}>{signature}</option>
          ))}
        </select>
        <label className="field">
          Quantize
          <select value={looper.quantize} onChange={(e) => looper.setQuantize(e.target.value as Quantize)}>
            {QUANTIZE.map((quantize) => (
              <option key={quantize}>{quantize}</option>
            ))}
          </select>
        </label>
        <button
          type="button"
          className="toggle"
          aria-pressed={looper.metronome}
          onClick={() => looper.setMetronome(!looper.metronome)}
        >
          Metronome
        </button>
        <button type="button" className="toggle" aria-pressed={looper.countIn} onClick={() => looper.setCountIn(!looper.countIn)}>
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
