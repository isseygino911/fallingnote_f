import { useState } from 'react';

interface Props {
  /** the file type, as the button names it */
  kind: 'PDF' | 'MEI';
  save: () => Promise<void>;
  /** the main action of where it stands */
  primary?: boolean;
}

/** "Download PDF" or "Download MEI", disabled while the file is being made. */
export function SaveButton({ kind, save, primary }: Props) {
  const [state, setState] = useState<'idle' | 'busy' | 'failed'>('idle');
  return (
    <>
      <button
        type="button"
        className={primary ? 'primary' : undefined}
        disabled={state === 'busy'}
        onClick={() => {
          setState('busy');
          save().then(
            () => setState('idle'),
            () => setState('failed'),
          );
        }}
      >
        {state === 'busy' ? `Making ${kind}…` : `Download ${kind}`}
      </button>
      {state === 'failed' && (
        <p className="error" role="alert">
          Could not make the {kind}.
        </p>
      )}
    </>
  );
}
