import { useSyncExternalStore } from 'react';
import { Library } from './library/Library.tsx';
import { Player } from './player/Player.tsx';
import { songIdFromHash } from './routes.ts';

function subscribeToHash(onChange: () => void) {
  window.addEventListener('hashchange', onChange);
  return () => window.removeEventListener('hashchange', onChange);
}

export function App() {
  const songId = useSyncExternalStore(subscribeToHash, () => songIdFromHash(window.location.hash));
  return songId ? <Player key={songId} songId={songId} /> : <Library />;
}
