import type { CSSProperties } from 'react';
import { useEffect, useRef } from 'react';
import type { ChannelId } from '../clock/desk.ts';
import type { Instruments } from '../clock/instruments.ts';
import { Fader, LayerMute, LayerSolo, LayerSound, LayerVolume, layerClass, trackColor } from './LoopBar.tsx';
import type { Looper } from './looper.ts';

/** The quietest level a meter shows, in decibels below full. */
const FLOOR_DB = 48;
/** How much of its height a meter keeps each frame as the sound dies away. */
const FALL = 0.92;

/** A level meter: the peak of what `level` reads, falling back slowly, and red when it clips. */
function Meter({ level }: { level: () => number }) {
  const ref = useRef<HTMLDivElement>(null);
  const read = useRef(level);
  read.current = level;
  useEffect(() => {
    let frame = 0;
    let shown = 0;
    const draw = () => {
      const peak = read.current();
      shown = Math.max(Math.max(0, 1 + (20 * Math.log10(peak)) / FLOOR_DB), shown * FALL);
      const el = ref.current;
      if (el) {
        el.style.setProperty('--level', `${Math.min(1, shown) * 100}%`);
        el.classList.toggle('clip', peak > 1);
      }
      frame = requestAnimationFrame(draw);
    };
    draw();
    return () => cancelAnimationFrame(frame);
  }, []);
  return <div ref={ref} className="meter" aria-hidden="true" />;
}

/** A small slider under a strip's fader, with its name. */
function Dial({
  name,
  value,
  min,
  label,
  shown,
  onChange,
}: {
  name: string;
  /** `min`–1 */
  value: number;
  min: -1 | 0;
  label: string;
  shown: string;
  onChange: (value: number) => void;
}) {
  return (
    <label className="strip-dial" data-tip={`${label}: ${shown}`}>
      {name}
      <input
        type="range"
        min={min * 100}
        max={100}
        step={5}
        value={Math.round(value * 100)}
        aria-label={label}
        style={{ '--played': `${((value - min) / (1 - min)) * 100}%` } as CSSProperties}
        onChange={(e) => onChange(Number(e.target.value) / 100)}
      />
    </label>
  );
}

const panShown = (pan: number) => (pan ? `${pan < 0 ? 'left' : 'right'} ${Math.round(Math.abs(pan) * 100)}%` : 'centre');

/**
 * The tracks as the channel strips of a mixing desk: each one's level on a fader beside its meter,
 * where it sits between the speakers, its reverb, mute, solo and sound; then the metronome and the master.
 */
export function Mixer({ looper, instruments }: { looper: Looper; instruments: Instruments }) {
  const level = (id: ChannelId | 'master') => () => instruments.desk.level(id);
  return (
    <section id="mixer-panel" className="mixer" aria-label="Mixer">
      <h2>Mixer</h2>
      {!looper.layers.length && <p>Record a track and its channel shows here, with a fader for its level.</p>}
      <ul>
        {looper.layers.map((layer, i) => (
          <li
            key={layer.id}
            className={[layerClass('strip', layer), !looper.audible(layer) && 'silent'].filter(Boolean).join(' ')}
            style={trackColor(layer)}
          >
            <output aria-hidden="true">{Math.round(layer.volume * 100)}</output>
            <div className="strip-fader">
              <LayerVolume looper={looper} layer={layer} />
              <Meter level={level(layer.id)} />
            </div>
            <Dial
              name="Pan"
              value={layer.pan}
              min={-1}
              label={`${layer.name} pan`}
              shown={panShown(layer.pan)}
              onChange={(pan) => looper.setPan(layer.id, pan)}
            />
            <Dial
              name="Rev"
              value={layer.reverb}
              min={0}
              label={`${layer.name} reverb`}
              shown={`${Math.round(layer.reverb * 100)}%`}
              onChange={(amount) => looper.setReverb(layer.id, amount)}
            />
            <div className="strip-buttons">
              <LayerMute looper={looper} layer={layer} />
              <LayerSolo looper={looper} layer={layer} />
            </div>
            <LayerSound looper={looper} layer={layer} instruments={instruments} />
            <span className="strip-name" data-tip={layer.name}>
              <span className="strip-number">{i + 1}</span>
              {layer.name}
            </span>
          </li>
        ))}
        <li className="strip master">
          <output aria-hidden="true">{Math.round(looper.clickLevel * 100)}</output>
          <div className="strip-fader">
            <Fader value={looper.clickLevel} label="Metronome volume" onChange={(level) => looper.setClickLevel(level)} />
          </div>
          <span className="strip-name">Click</span>
        </li>
        <li className="strip master">
          <output aria-hidden="true">{Math.round(looper.master * 100)}</output>
          <div className="strip-fader">
            <Fader value={looper.master} label="Master volume" onChange={(level) => looper.setMaster(level)} />
            <Meter level={level('master')} />
          </div>
          <span className="strip-name">Master</span>
        </li>
      </ul>
    </section>
  );
}
