import type { CSSProperties } from 'react';
import { keyLabel, keyOf, KEYS, keyValue } from './scale.ts';
import { useEffect, useRef, useState } from 'react';
import { Icon } from '../Icon.tsx';
import type { Instruments } from '../clock/instruments.ts';
import { isTyping } from './DrumPanel.tsx';
import type { Layer, Looper } from './looper.ts';
import { MAX_BPM, MIN_BPM } from './looper.ts';
import type { Quantize, Swing, TimeSignature } from './loops.ts';
import { QUANTIZE, SWING_LABELS, SWINGS, TIME_SIGNATURES } from './loops.ts';
import { SoundSelect } from './SoundSelect.tsx';

/** Taps further apart than this start a new count, ms. */
const TAP_GAP = 2000;

/** The tempo as a number field between − and +; what is typed applies on Enter or leaving the field. Tapping the beat sets it too. */
function Tempo({ looper }: { looper: Looper }) {
  const [draft, setDraft] = useState<string | null>(null);
  const taps = useRef<number[]>([]);
  const tap = () => {
    const now = performance.now();
    const recent = taps.current.filter((at) => now - at < TAP_GAP).slice(-4);
    taps.current = [...recent, now];
    // the average gap between the last taps is one beat
    if (recent.length) looper.setBpm(60000 / ((now - recent[0]) / recent.length));
  };
  const commit = () => {
    const bpm = Number(draft);
    if (draft !== null && draft.trim() && Number.isFinite(bpm)) looper.setBpm(bpm);
    setDraft(null);
  };
  return (
    <>
      <div className="tempo" role="group" aria-label="Tempo">
      <button type="button" aria-label="Slower" data-tip="Slower" onClick={() => looper.setBpm(looper.bpm - 1)}>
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
      <button type="button" aria-label="Faster" data-tip="Faster" onClick={() => looper.setBpm(looper.bpm + 1)}>
        +
      </button>
      </div>
      <button type="button" className="lcd-label tap" data-tip="Tap the beat here to set the tempo" onClick={tap}>
        Tap tempo
      </button>
    </>
  );
}

/** The layer's name with how long it is; click to rename. */
export function LayerName({ looper, layer }: { looper: Looper; layer: Layer }) {
  const [editing, setEditing] = useState(false);
  const bars = `${layer.bars} ${layer.bars === 1 ? 'bar' : 'bars'}`;
  return editing ? (
    <input
      type="text"
      aria-label="Track name"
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
    <button type="button" className="layer-name" data-tip="Rename" onClick={() => setEditing(true)}>
      <span className="layer-title">{layer.name}</span>
      <span className="layer-bars">{bars}</span>
    </button>
  );
}

/** R: the next recording goes into this track instead of a new one. */
export function LayerArm({ looper, layer }: { looper: Looper; layer: Layer }) {
  const armed = looper.armed === layer.id;
  return (
    <button
      type="button"
      className="toggle arm"
      aria-pressed={armed}
      aria-label={`Record into ${layer.name}`}
      data-tip={armed ? 'Record adds to this track. Click to make Record start a new track again' : 'Arm: make Record add to this track instead of starting a new one'}
      onClick={() => looper.arm(layer.id)}
    >
      <Icon name="arm" />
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
      data-tip="Mute: silence this track"
      onClick={() => looper.toggleMute(layer.id)}
    >
      <Icon name="mute" />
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
      data-tip="Solo: hear only this track"
      onClick={() => looper.toggleSolo(layer.id)}
    >
      <Icon name="solo" />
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
      step={1}
      value={percent}
      aria-label={label}
      data-tip={`Volume ${percent}%`}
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

const RECORD_LABEL = { off: 'Record', 'count-in': 'Cancel', recording: 'Done' };
const RECORD_HINT = {
  off: 'Record what you play on the keys or the drum pads as a new track, or into the armed track',
  'count-in': 'Cancel the recording before it starts',
  recording: 'Finish: what you played is kept',
};

/**
 * The toolbar's transport (play, stop, record, loop), its display (position, tempo, meter, quantize)
 * and the click toggles. Its keys: Space plays and stops, R records, L loops, K is the metronome and
 * Home goes back to bar 1; `taken` says a key is a drum pad's just now.
 */
export function LoopControls({ looper, taken }: { looper: Looper; taken: (code: string) => boolean }) {
  const { beat, recording, layers, region } = looper;
  const waiting = beat?.countIn;
  const looping = looper.repeat || region !== null;
  const toStart = () => {
    looper.setStart(0);
    if (looper.beat && looper.recording === 'off') looper.playAll();
  };
  const toggleRecord = () => (looper.recording === 'off' ? looper.record() : looper.done());
  const toggleLoop = () => {
    const on = looper.repeat || looper.region !== null;
    if (looper.region) looper.setRegion(null);
    looper.setRepeat(!on);
  };
  // the keys of any studio; a focused button keeps its own Space
  const keys = useRef({ taken, toStart, toggleRecord, toggleLoop });
  keys.current = { taken, toStart, toggleRecord, toggleLoop };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.repeat || e.metaKey || e.ctrlKey || e.altKey) return;
      if (!(e.target instanceof HTMLElement) || isTyping(e.target) || e.target.closest('button')) return;
      if (keys.current.taken(e.code)) return;
      if (e.key === ' ') {
        if (looper.beat || looper.recording !== 'off') looper.stopAll();
        else looper.playAll();
      } else if (e.code === 'KeyR') keys.current.toggleRecord();
      else if (e.code === 'KeyL') keys.current.toggleLoop();
      else if (e.code === 'KeyK') looper.setMetronome(!looper.metronome);
      else if (e.key === 'Home') keys.current.toStart();
      else return;
      e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [looper]);
  return (
    <>
      <div className="transport" role="group" aria-label="Transport">
        <button type="button" aria-label="Back to start" data-tip="Back to bar 1" data-key="Home" onClick={toStart}>
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M6 6h2v12H6zM9.5 12l8.5 6V6z" />
          </svg>
        </button>
        <button
          type="button"
          className={beat && recording === 'off' ? 'play on' : 'play'}
          aria-label="Play all"
          data-tip="Play every track from the start marker" data-key="Space"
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
          data-tip="Stop" data-key="Space"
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
          data-tip={RECORD_HINT[recording]}
          data-key="R"
          onClick={toggleRecord}
        >
          <span className="record-dot" aria-hidden="true" />
          {RECORD_LABEL[recording]}
        </button>
        <button
          type="button"
          className="repeat"
          aria-label="Loop"
          aria-pressed={looping}
          data-tip={
            region
              ? `Looping bars ${region.from + 1}–${region.to}. Click to stop looping`
              : "Loop: at the song's end, play it again from bar 1. Select bars in the ruler to loop only those"
          }
          data-key="L"
          onClick={toggleLoop}
        >
          <Icon name="loop" />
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
        </div>
        <label className="lcd-cell">
          <select
            aria-label="Time signature"
            value={looper.signature}
            disabled={looper.signatureLocked}
            data-tip={
              looper.signatureLocked
                ? 'The time signature cannot change while recording'
                : 'Time signature: the notes stay where they are and the bar lines move under them'
            }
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
            data-tip="Quantize: what you record snaps to this grid, so playing a little early or late still lands on the beat"
            value={looper.quantize}
            onChange={(e) => looper.setQuantize(e.target.value as Quantize)}
          >
            {QUANTIZE.map((quantize) => (
              <option key={quantize}>{quantize}</option>
            ))}
          </select>
          <span className="lcd-label">Quantize</span>
        </label>
        <label className="lcd-cell">
          <select
            aria-label="Swing"
            data-tip="Swing: plays the off-beat notes a little late, for a shuffle or hip-hop feel. It changes how the song plays, not where its notes are written"
            value={looper.swing}
            onChange={(e) => looper.setSwing(Number(e.target.value) as Swing)}
          >
            {SWINGS.map((swing) => (
              <option key={swing} value={swing}>
                {SWING_LABELS[swing]}
              </option>
            ))}
          </select>
          <span className="lcd-label">Swing</span>
        </label>
        <label className="lcd-cell">
          <select
            aria-label="Key"
            data-tip="Key: the scale your song uses. The note editor and the piano mark its notes, so it is easy to stay in tune. It changes no note"
            value={keyValue(looper.key)}
            onChange={(e) => looper.setKey(keyOf(e.target.value))}
          >
            <option value="">Any</option>
            {KEYS.map((key) => (
              <option key={keyValue(key)} value={keyValue(key)}>
                {keyLabel(key)}
              </option>
            ))}
          </select>
          <span className="lcd-label">Key</span>
        </label>
      </div>
      <div className="group clicks" role="group" aria-label="Clicks">
        <button
          type="button"
          className="toggle"
          aria-pressed={looper.metronome}
          aria-label="Metronome"
          data-tip="Metronome: a click on every beat. Its level is in the Mixer" data-key="K"
          onClick={() => looper.setMetronome(!looper.metronome)}
        >
          <Icon name="metronome" />
        </button>
        <button
          type="button"
          className="toggle"
          aria-pressed={looper.countIn}
          aria-label="Count-in"
          data-tip="Count-in: a bar of clicks before recording starts"
          onClick={() => looper.setCountIn(!looper.countIn)}
        >
          1234
        </button>
      </div>
    </>
  );
}
