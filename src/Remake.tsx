import { useState } from 'react';
import { deleteSheet } from './api.ts';

interface Props {
  songId: string;
  /** called once the cached score is gone, so the caller can ask for a new one */
  onRemade: () => void;
}

/** "Remake score", which asks once more before it throws the cached score away. */
export function Remake({ songId, onRemade }: Props) {
  const [confirming, setConfirming] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!confirming) {
    return (
      <button type="button" onClick={() => setConfirming(true)}>
        Remake score
      </button>
    );
  }

  const remake = () => {
    setError(null);
    // stays set on success: onRemade takes this button off the screen
    setPending(true);
    deleteSheet(songId).then(onRemade, (reason: Error) => {
      setPending(false);
      setError(`Could not remake the score: ${reason.message}`);
    });
  };

  return (
    <>
      <div className="confirm" role="group" aria-label="Remake score">
        <span>Make the score again? It takes about half a minute.</span>
        <button type="button" className="danger" disabled={pending} onClick={remake}>
          Remake
        </button>
        <button type="button" onClick={() => setConfirming(false)}>
          Cancel
        </button>
      </div>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </>
  );
}
