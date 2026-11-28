import { useSyncExternalStore } from 'react';
import { NO_SONG, songIdFromHash } from './routes.ts';
import { Sheet } from './Sheet.tsx';

function subscribeToHash(onChange: () => void) {
  window.addEventListener('hashchange', onChange);
  return () => window.removeEventListener('hashchange', onChange);
}

export function App() {
  const songId = useSyncExternalStore(subscribeToHash, () => songIdFromHash(window.location.hash));
  if (songId) return <Sheet key={songId} songId={songId} />;
  return (
    <main className="notice">
      <p>{NO_SONG}</p>
    </main>
  );
}
