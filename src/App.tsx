import { AppNav } from './AppNav.tsx';
import { Library } from './library/Library.tsx';
import { Player } from './player/Player.tsx';
import { usePathname } from './router.ts';
import { pageFromPath, songIdFromPath } from './routes.ts';
import { Sheet } from './sheet/Sheet.tsx';
import { Transpose } from './transpose/Transpose.tsx';

export function App() {
  const pathname = usePathname();
  const page = pageFromPath(pathname);
  const songId = songIdFromPath(pathname);
  if (songId !== null) {
    return page === 'sheet' ? <Sheet key={songId} songId={songId} /> : <Player key={songId} songId={songId} />;
  }
  return (
    <>
      <AppNav current={page === 'transpose' ? 'transpose' : 'songs'} />
      {page === 'transpose' ? <Transpose /> : <Library />}
    </>
  );
}
