import { keyName, pitchClassName } from '../shared/key.ts';
import type { Key } from '../shared/types.ts';

interface Props {
  value: Key;
  /** the detected key, offered as a reset while an override is in place */
  detected: Key | null;
  onChange: (key: Key | null) => void;
}

const TONICS = Array.from({ length: 12 }, (_, tonic) => tonic);

export function KeyEditor({ value, detected, onChange }: Props) {
  return (
    <div className="key-editor">
      <span>Song key</span>
      <select
        aria-label="Tonic"
        value={value.tonic}
        onChange={(e) => onChange({ ...value, tonic: Number(e.target.value) })}
      >
        {TONICS.map((tonic) => (
          <option key={tonic} value={tonic}>
            {pitchClassName(tonic)}
          </option>
        ))}
      </select>
      <select
        aria-label="Mode"
        value={value.mode}
        onChange={(e) => onChange({ ...value, mode: e.target.value as Key['mode'] })}
      >
        <option value="major">major</option>
        <option value="minor">minor</option>
      </select>
      {detected && (
        <button type="button" onClick={() => onChange(null)}>
          Use detected ({keyName(detected)})
        </button>
      )}
    </div>
  );
}
