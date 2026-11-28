import { useEffect, useState } from 'react';
import type { SheetStatus } from './api.ts';
import { HttpError, getSheet, startSheet } from './api.ts';
import { NO_SONG, playerHref } from './routes.ts';
import { ScoreView } from './ScoreView.tsx';

const POLL_MS = 1000;

/** Follows a song's score from "asked for" to ready, then shows it. */
export function Sheet({ songId }: { songId: string }) {
  // null until the backend has answered the request to start
  const [sheet, setSheet] = useState<SheetStatus | null>(null);
  // set when the backend has no use for this song id: nothing to retry
  const [notice, setNotice] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;
    let timer: number | undefined;
    const fail = (reason: Error) => {
      if (cancelled) return;
      if (reason instanceof HttpError && reason.status === 404) setNotice('This song no longer exists.');
      else if (reason instanceof HttpError && reason.status === 400) setNotice(NO_SONG);
      else setSheet({ status: 'failed', error: reason.message });
    };
    const follow = (next: SheetStatus) => {
      if (cancelled) return;
      setSheet(next);
      if (next.status === 'queued' || next.status === 'processing') {
        timer = window.setTimeout(() => getSheet(songId).then(follow, fail), POLL_MS);
      }
    };
    setSheet(null);
    startSheet(songId).then(follow, fail);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [songId, attempt]);

  const startAgain = () => setAttempt((n) => n + 1);

  if (notice) {
    return (
      <main className="notice">
        <p>{notice}</p>
        <a className="button" href={playerHref()}>
          Open the player
        </a>
      </main>
    );
  }
  if (sheet?.status === 'ready') {
    // a ready score always has a title
    return <ScoreView songId={songId} title={sheet.title!} onRemade={startAgain} />;
  }
  if (sheet?.status === 'failed' || sheet?.status === 'missing') {
    return (
      <main className="notice">
        <p role="alert">Could not make the score: {sheet.error ?? 'it is missing'}</p>
        <button type="button" className="primary" onClick={startAgain}>
          Try again
        </button>
        <a className="button" href={playerHref(songId)}>
          Back to the player
        </a>
      </main>
    );
  }
  return (
    <main className="notice">
      <p role="status">
        {!sheet
          ? 'Opening…'
          : sheet.status === 'queued'
            ? 'Waiting for another score to finish…'
            : 'Making the score. This takes about half a minute…'}
      </p>
      <progress aria-label="Making the score" />
      <a className="button" href={playerHref(songId)}>
        Back to the player
      </a>
    </main>
  );
}
