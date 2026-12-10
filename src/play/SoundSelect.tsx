import type { Instruments, SampleState } from '../clock/instruments.ts';
import type { Sound } from '../clock/sounds.ts';
import { SOUND_LABELS, SOUNDS } from '../clock/sounds.ts';

/** What a sound's loading has come to, in words. */
export const soundStatus = (sound: Sound, state: SampleState) =>
  ({ loading: `Loading ${SOUND_LABELS[sound]}…`, ready: SOUND_LABELS[sound], error: `${SOUND_LABELS[sound]} failed to load` })[
    state
  ];

/** Picks what the keyboard or a track plays as; the sound picked starts loading, and says so until it can be heard. */
export function SoundSelect({
  value,
  label,
  instruments,
  onChange,
}: {
  value: Sound;
  label: string;
  instruments: Instruments;
  onChange: (sound: Sound) => void;
}) {
  // asking starts the sound loading, once
  const state = instruments.state(value);
  return (
    <select
      className="sound-select"
      data-state={state}
      aria-label={label}
      data-tip={soundStatus(value, state)}
      value={value}
      onChange={(e) => onChange(e.target.value as Sound)}
    >
      {SOUNDS.map((sound) => (
        <option key={sound} value={sound}>
          {SOUND_LABELS[sound]}
        </option>
      ))}
    </select>
  );
}
