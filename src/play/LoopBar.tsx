import { useState } from 'react';
import type { Layer, Looper } from './looper.ts';
import { MAX_BPM, MIN_BPM } from './looper.ts';
import type { Quantize, TimeSignature } from './loops.ts';
import { QUANTIZE, TIME_SIGNATURES } from './loops.ts';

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
function LayerChip({ looper, layer }: { looper: Looper; layer: Layer }) {
  const [editing, setEditing] = useState(false);
  const bars = `${layer.bars} ${layer.bars === 1 ? 'bar' : 'bars'}`;
  return (
    <li className={['layer', layer.playing && 'playing', layer.drums && 'drums'].filter(Boolean).join(' ')}>
      <button
        type="button"
        aria-label={`${layer.playing ? 'Stop' : 'Play'} ${layer.name}`}
        onClick={() => looper.toggleLayer(layer.id)}
      >
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d={layer.playing ? 'M6 6h12v12H6z' : 'M8 5l11 7-11 7z'} />
        </svg>
      </button>
      {editing ? (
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
          {layer.name} · {bars}
        </button>
      )}
      <button type="button" aria-label={`Delete ${layer.name}`} onClick={() => looper.deleteLayer(layer.id)}>
        ×
      </button>
    </li>
  );
}

const RECORD_LABEL = { off: 'Record', 'count-in': 'Cancel', recording: 'Done' };

/** Tempo, meter, recording and the layers of the loops. */
export function LoopBar({ looper }: { looper: Looper }) {
  const { beat, recording, layers } = looper;
  return (
    <>
      <div className="bar loop-bar">
        <Tempo looper={looper} />
        <label className="field">
          Time signature
          <select
            value={looper.signature}
            disabled={looper.signatureLocked}
            title={looper.signatureLocked ? 'Delete every layer to change the time signature' : undefined}
            onChange={(e) => looper.setSignature(e.target.value as TimeSignature)}
          >
            {TIME_SIGNATURES.map((signature) => (
              <option key={signature}>{signature}</option>
            ))}
          </select>
        </label>
        <label className="field">
          Quantize
          <select value={looper.quantize} onChange={(e) => looper.setQuantize(e.target.value as Quantize)}>
            {QUANTIZE.map((quantize) => (
              <option key={quantize}>{quantize}</option>
            ))}
          </select>
        </label>
        <button type="button" aria-pressed={looper.metronome} onClick={() => looper.setMetronome(!looper.metronome)}>
          Metronome
        </button>
        <button type="button" aria-pressed={looper.countIn} onClick={() => looper.setCountIn(!looper.countIn)}>
          Count-in
        </button>
        <span
          // remounted on every beat so its pulse plays again
          key={beat ? `${beat.bar}.${beat.beat}` : 'stopped'}
          className={beat ? (beat.beat === 1 ? 'beat-counter downbeat' : 'beat-counter') : 'beat-counter stopped'}
          aria-hidden="true"
        >
          {beat ? (beat.countIn ? `Count-in ${beat.beat}` : `${beat.bar}.${beat.beat}`) : '–'}
        </span>
        <button
          type="button"
          className={recording === 'off' ? 'record' : 'record danger'}
          onClick={() => (recording === 'off' ? looper.record() : looper.done())}
        >
          <span className="record-dot" aria-hidden="true" />
          {RECORD_LABEL[recording]}
        </button>
        <button type="button" disabled={!layers.length} onClick={() => looper.playAll()}>
          Play all
        </button>
        <button type="button" disabled={!beat && recording === 'off'} onClick={() => looper.stopAll()}>
          Stop all
        </button>
      </div>
      {layers.length > 0 && (
        <ul className="layers" aria-label="Loop layers">
          {layers.map((layer) => (
            <LayerChip key={layer.id} looper={looper} layer={layer} />
          ))}
        </ul>
      )}
    </>
  );
}
