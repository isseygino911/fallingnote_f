import { useEffect, useState } from 'react';
import type { SampleState } from '../clock/piano.ts';
import type { Kit, PadSound } from './drumKits.ts';
import { KIT_NAMES, KITS, soundLabel } from './drumKits.ts';
import type { DrumSetup } from './drumSetup.ts';
import { DEFAULT_SETUP, KEY_ROWS, keyLabel, padForKey, withKey, withKit, withSound } from './drumSetup.ts';

/** Pads as laid out: 5–8 on top, 1–4 below, as on a drum controller. */
const PAD_ORDER = [4, 5, 6, 7, 0, 1, 2, 3];

const STATE_LABEL: Record<SampleState, string> = {
  loading: 'Loading drums…',
  ready: '',
  error: 'Drum samples failed to load',
};

const soundValue = ({ kit, sound }: PadSound) => `${kit}|${sound}`;

/** Typing into a field is not drumming. */
export const isTyping = (target: EventTarget | null) =>
  target instanceof HTMLElement && (target.isContentEditable || ['INPUT', 'SELECT', 'TEXTAREA'].includes(target.tagName));

interface Props {
  setup: DrumSetup;
  onSetup: (setup: DrumSetup) => void;
  state: SampleState;
  /** how often each pad has been hit; a change flashes the pad */
  hits: number[];
  onHit: (pad: number) => void;
  /** the pad waiting for a key or MIDI note while setting up, or null */
  armed: number | null;
  onArm: (pad: number | null) => void;
}

/** Eight drum pads: hit them by click, computer key or MIDI pad, and pick each one's sound. */
export function DrumPanel({ setup, onSetup, state, hits, onHit, armed, onArm }: Props) {
  const [settingUp, setSettingUp] = useState(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.repeat || e.metaKey || e.ctrlKey || e.altKey || isTyping(e.target)) return;
      if (armed !== null) {
        if (e.code === 'Escape') onArm(null);
        else if (KEY_ROWS.some((row) => row.includes(e.code))) {
          onSetup(withKey(setup, armed, e.code));
          onArm(null);
        } else return;
        e.preventDefault();
        return;
      }
      const pad = padForKey(setup, e.code);
      if (pad === null) return;
      e.preventDefault();
      onHit(pad);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [setup, onSetup, onHit, armed, onArm]);

  const toggleSetup = () => {
    setSettingUp(!settingUp);
    onArm(null);
  };

  return (
    <aside id="drum-panel" className="drums" aria-label="Drums">
      <div className="drum-head">
        <h2>Drums</h2>
        <label className="field">
          Kit
          <select value={setup.kit} onChange={(e) => onSetup(withKit(setup, e.target.value as Kit))}>
            {KIT_NAMES.map((kit) => (
              <option key={kit}>{kit}</option>
            ))}
          </select>
        </label>
        <button type="button" aria-pressed={settingUp} onClick={toggleSetup}>
          Set up keys &amp; pads
        </button>
        {settingUp && (
          <button
            type="button"
            onClick={() => onSetup({ ...setup, keys: DEFAULT_SETUP.keys, notes: DEFAULT_SETUP.notes })}
          >
            Reset keys &amp; pads
          </button>
        )}
        <p className={state === 'error' ? 'drum-status off' : 'drum-status'} role="status">
          {settingUp
            ? armed === null
              ? 'Click a pad, then press a computer key or hit a pad on your MIDI keyboard.'
              : `Pad ${armed + 1}: press a computer key or hit a MIDI pad. Esc cancels.`
            : STATE_LABEL[state]}
        </p>
      </div>
      <div className="drum-body">
        <div className="pads">
          {PAD_ORDER.map((pad) => {
            const sound = setup.pads[pad];
            const key = setup.keys[pad];
            const note = setup.notes[pad];
            return (
              <div key={pad} className={armed === pad ? 'pad-cell armed' : 'pad-cell'}>
                <button
                  type="button"
                  className="pad"
                  aria-label={`Pad ${pad + 1}: ${soundLabel(sound.sound)}`}
                  onPointerDown={() => (settingUp ? onArm(armed === pad ? null : pad) : onHit(pad))}
                >
                  {/* remounted on every hit so its flash plays again */}
                  <span key={hits[pad]} className={hits[pad] ? 'pad-flash' : undefined} aria-hidden="true" />
                  <span className="pad-name">{soundLabel(sound.sound)}</span>
                  <span className="pad-keys">
                    {key && <kbd>{keyLabel(key)}</kbd>}
                    {settingUp && <span>{note === null ? 'MIDI –' : `MIDI ${note}`}</span>}
                  </span>
                </button>
                <select
                  aria-label={`Sound for pad ${pad + 1}`}
                  value={soundValue(sound)}
                  onChange={(e) => {
                    const [kit, name] = e.target.value.split('|') as [Kit, string];
                    onSetup(withSound(setup, pad, { kit, sound: name }));
                  }}
                >
                  {KIT_NAMES.map((kit) => (
                    <optgroup key={kit} label={kit}>
                      {KITS[kit].map((name) => (
                        <option key={name} value={soundValue({ kit, sound: name })}>
                          {soundLabel(name)}
                        </option>
                      ))}
                    </optgroup>
                  ))}
                </select>
              </div>
            );
          })}
        </div>
        {settingUp && (
          <div className="key-map" aria-label="Computer keys for the pads">
            {KEY_ROWS.map((row, r) => (
              <div key={r} className="key-row">
                {row.map((code) => {
                  const pad = padForKey(setup, code);
                  return (
                    <button
                      key={code}
                      type="button"
                      className={pad === null ? 'key' : 'key assigned'}
                      disabled={armed === null}
                      data-tip={pad === null ? undefined : `Pad ${pad + 1}: ${soundLabel(setup.pads[pad].sound)}`}
                      onClick={() => {
                        if (armed === null) return;
                        onSetup(withKey(setup, armed, code));
                        onArm(null);
                      }}
                    >
                      {keyLabel(code)}
                      {pad !== null && <small>{pad + 1}</small>}
                    </button>
                  );
                })}
              </div>
            ))}
          </div>
        )}
      </div>
    </aside>
  );
}
