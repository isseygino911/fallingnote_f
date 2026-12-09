import type { Instruments } from '../clock/instruments.ts';
import { Fader, LayerMute, LayerSolo, LayerSound, LayerVolume, layerClass, trackColor } from './LoopBar.tsx';
import type { Looper } from './looper.ts';

/** The tracks as the channel strips of a mixing desk: each one's level on a fader, mute, solo and sound; then the master. */
export function Mixer({ looper, instruments }: { looper: Looper; instruments: Instruments }) {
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
            <LayerVolume looper={looper} layer={layer} />
            <div className="strip-buttons">
              <LayerMute looper={looper} layer={layer} />
              <LayerSolo looper={looper} layer={layer} />
            </div>
            <LayerSound looper={looper} layer={layer} instruments={instruments} />
            <span className="strip-name" title={layer.name}>
              <span className="strip-number">{i + 1}</span>
              {layer.name}
            </span>
          </li>
        ))}
        <li className="strip master">
          <output aria-hidden="true">{Math.round(looper.master * 100)}</output>
          <Fader value={looper.master} label="Master volume" onChange={(level) => looper.setMaster(level)} />
          <span className="strip-name">Master</span>
        </li>
      </ul>
    </section>
  );
}
