import type { ReactNode } from 'react';
import { songPath } from '../routes.ts';
import { SongHeader } from '../SongHeader.tsx';

interface Props {
  songId: string;
  /** unknown until the score is ready */
  title?: string;
  /** nothing plays here, so the other tab gets the position playback would start at */
  time: number;
  children: ReactNode;
}

/** A song's sheet page while there is no score to play: the song header over a message. */
export function SheetNotice({ songId, title = 'Sheet music', time, children }: Props) {
  return (
    <>
      <SongHeader title={title} current="sheet" otherHref={() => songPath(songId, time)} />
      <main className="notice">{children}</main>
    </>
  );
}
