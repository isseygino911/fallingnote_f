import { useSyncExternalStore } from 'react';
import { NO_SONG, TRANSPOSE_HREF, isTransposeHash, playerHref, songIdFromHash } from './routes.ts';
import { Sheet } from './Sheet.tsx';
import { Transpose } from './Transpose.tsx';

function subscribeToHash(onChange: () => void) {
  window.addEventListener('hashchange', onChange);
  return () => window.removeEventListener('hashchange', onChange);
}

export function App() {
  const hash = useSyncExternalStore(subscribeToHash, () => window.location.hash);
  if (isTransposeHash(hash)) return <Transpose />;
  const songId = songIdFromHash(hash);
  if (songId) return <Sheet key={songId} songId={songId} />;
  return (
    <main className="notice">
      <p>{NO_SONG}</p>
      <a className="button" href={playerHref()}>
        Open the player
      </a>
      <a className="button" href={TRANSPOSE_HREF}>
        Transpose a sheet
      </a>
    </main>
  );
}
