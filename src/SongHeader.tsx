import type { MouseEvent } from 'react';
import { Link } from './router.ts';
import { LIBRARY_PATH } from './routes.ts';

const TABS = [
  { id: 'notes', label: 'Falling notes' },
  { id: 'sheet', label: 'Sheet music' },
] as const;

interface Props {
  title: string;
  current: 'notes' | 'sheet';
  /** where the other tab leads, read at the moment of the click so it carries the position */
  otherHref: () => string;
}

/** The top row inside a song: back to Songs, the title, and the two views of the song. */
export function SongHeader({ title, current, otherHref }: Props) {
  // every way of following the link: a click, a middle click, and the context menu's "open in new tab"
  const refreshHref = (event: MouseEvent<HTMLAnchorElement>) => {
    event.currentTarget.setAttribute('href', otherHref());
  };

  return (
    <header className="song-header">
      <Link className="button" href={LIBRARY_PATH} aria-label="Back to Songs">
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M15 5l-7 7 7 7" />
        </svg>
      </Link>
      <h1 className="song-title">{title}</h1>
      <nav className="tabs" aria-label="View">
        {TABS.map(({ id, label }) =>
          id === current ? (
            <span key={id} aria-current="page">
              {label}
            </span>
          ) : (
            <Link
              key={id}
              href={otherHref()}
              onClick={refreshHref}
              onAuxClick={refreshHref}
              onContextMenu={refreshHref}
            >
              {label}
            </Link>
          ),
        )}
      </nav>
    </header>
  );
}
