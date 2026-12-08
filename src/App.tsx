import { AppNav } from './AppNav.tsx';
import { Library } from './library/Library.tsx';
import { SheetList } from './library/SheetList.tsx';
import { Playground } from './play/Playground.tsx';
import { Player } from './player/Player.tsx';
import { usePathname } from './router.ts';
import { pageFromPath, songIdFromPath, uploadIdFromPath } from './routes.ts';
import { Sheet } from './sheet/Sheet.tsx';
import { Transpose } from './transpose/Transpose.tsx';
import { UploadSheet } from './transpose/UploadSheet.tsx';

export function App() {
  const pathname = usePathname();
  const page = pageFromPath(pathname);
  const songId = songIdFromPath(pathname);
  if (songId !== null) {
    return page === 'sheet' ? <Sheet key={songId} songId={songId} /> : <Player key={songId} songId={songId} />;
  }
  if (page === 'play') return <Playground />;
  const uploadId = uploadIdFromPath(pathname);
  return (
    <>
      <AppNav current={page === 'library' ? 'songs' : page === 'transpose' ? 'transpose' : 'sheets'} />
      {page === 'transpose' ? (
        <Transpose />
      ) : page === 'sheets' ? (
        <SheetList />
      ) : uploadId !== null ? (
        <UploadSheet key={uploadId} id={uploadId} />
      ) : (
        <Library />
      )}
    </>
  );
}
