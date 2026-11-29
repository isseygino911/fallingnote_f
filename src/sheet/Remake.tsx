import { useEffect, useRef, useState } from 'react';
import { deleteSheet } from '../api/sheets.ts';

interface Props {
  songId: string;
  /** called once the cached score is gone, so the caller can ask for a new one */
  onRemade: () => void;
  /** the failure to show, where it stays in view; null when a new try starts */
  onError: (message: string | null) => void;
}

/**
 * "Remake score", which asks once more before it throws the cached score away. Inside a Menu the
 * question takes the button's place in the open menu, and either answer closes it.
 */
export function Remake({ songId, onRemade, onError }: Props) {
  const [confirming, setConfirming] = useState(false);
  const [pending, setPending] = useState(false);
  const question = useRef<HTMLDivElement>(null);

  useEffect(() => {
    // a Menu closed with the question in it opens on the button again
    const menu = question.current?.closest('details');
    if (!menu) return;
    const reset = () => {
      if (!menu.open) setConfirming(false);
    };
    menu.addEventListener('toggle', reset);
    return () => menu.removeEventListener('toggle', reset);
  }, [confirming]);

  if (!confirming) {
    return (
      <button type="button" disabled={pending} onClick={() => setConfirming(true)}>
        Remake score
      </button>
    );
  }

  const remake = () => {
    onError(null);
    // stays set on success: onRemade takes this button off the screen
    setPending(true);
    deleteSheet(songId).then(onRemade, (reason: Error) => {
      setPending(false);
      onError(`Could not remake the score: ${reason.message}`);
    });
  };

  return (
    <div className="confirm" role="group" aria-label="Remake score" ref={question}>
      <span>Make the score again? It takes about half a minute.</span>
      <button type="button" className="danger" data-closes disabled={pending} onClick={remake}>
        Remake
      </button>
      <button type="button" data-closes onClick={() => setConfirming(false)}>
        Cancel
      </button>
    </div>
  );
}
