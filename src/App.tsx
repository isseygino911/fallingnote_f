import { useSyncExternalStore } from 'react';
import { AppNav } from './AppNav.tsx';
import { NO_SONG, isTransposeHash, songIdFromHash } from './routes.ts';
import { Sheet } from './Sheet.tsx';
import { Transpose } from './Transpose.tsx';

function subscribeToHash(onChange: () => void) {
  window.addEventListener('hashchange', onChange);
  return () => window.removeEventListener('hashchange', onChange);
}

export function App() {
  const hash = useSyncExternalStore(subscribeToHash, () => window.location.hash);
  if (isTransposeHash(hash)) {
    return (
      <>
        <AppNav current="transpose" />
        <Transpose />
      </>
    );
  }
  const songId = songIdFromHash(hash);
  if (songId) return <Sheet key={songId} songId={songId} />;
  return (
    <>
      <AppNav current={null} />
      <main className="notice">
        <p>{NO_SONG}</p>
      </main>
    </>
  );
}
