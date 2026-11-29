import { useEffect, useState } from 'react';
import { HttpError } from '../api/base.ts';
import type { SheetStatus } from '../api/sheets.ts';
import { getSheet, startSheet } from '../api/sheets.ts';
import { AppNav } from '../AppNav.tsx';
import { NO_SONG, timeFromSearch } from '../routes.ts';
import { ScoreView } from './ScoreView.tsx';
import { SheetNotice } from './SheetNotice.tsx';

const POLL_MS = 1000;

/** Follows a song's score from "asked for" to ready, then shows it. */
export function Sheet({ songId }: { songId: string }) {
  // null until the backend has answered the request to start
  const [sheet, setSheet] = useState<SheetStatus | null>(null);
  // set when the backend has no use for this song id: nothing to retry
  const [notice, setNotice] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  // where playback starts: the position the link carried, until a remake makes it stale
  const [startAt, setStartAt] = useState(() => timeFromSearch(location.search));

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
  const remade = () => {
    setStartAt(0);
    startAgain();
  };

  if (notice) {
    return (
      <>
        <AppNav current={null} />
        <main className="notice">
          <p>{notice}</p>
        </main>
      </>
    );
  }
  if (sheet?.status === 'ready') {
    // a ready score always has a title
    return <ScoreView songId={songId} title={sheet.title!} startAt={startAt} onRemade={remade} />;
  }
  if (sheet?.status === 'failed' || sheet?.status === 'missing') {
    return (
      <SheetNotice songId={songId} title={sheet.title} time={startAt}>
        <p role="alert">Could not make the score: {sheet.error ?? 'it is missing'}</p>
        <button type="button" className="primary" onClick={startAgain}>
          Try again
        </button>
      </SheetNotice>
    );
  }
  return (
    <SheetNotice songId={songId} title={sheet?.title} time={startAt}>
      <p role="status">
        {!sheet
          ? 'Opening…'
          : sheet.status === 'queued'
            ? 'Waiting for another score to finish…'
            : 'Making the score. This takes about half a minute…'}
      </p>
      <progress aria-label="Making the score" />
    </SheetNotice>
  );
}
