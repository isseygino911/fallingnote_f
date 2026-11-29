import type { FormEvent } from 'react';
import { useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import type { SongMeta } from '../shared/types.ts';
import { deleteSong, updateSong } from '../api/songs.ts';
import { formatTime } from '../format.ts';
import { Menu } from '../Menu.tsx';
import { transposedKeyLabel } from '../player/transposeLabel.ts';
import { Link } from '../router.ts';
import { songPath } from '../routes.ts';

const STAGE = {
  queued: 'Waiting to start…',
  downloading: 'Downloading audio…',
  transcribing: 'Transcribing notes…',
};

interface Props {
  song: SongMeta;
  onChange: (song: SongMeta) => void;
  onDelete: (id: string) => void;
}

function details(song: SongMeta): string {
  if (song.status === 'error') return `Failed: ${song.error ?? 'unknown error'}`;
  if (song.status !== 'ready') return STAGE[song.status];
  const key = song.keyOverride ?? song.detectedKey;
  // the key the song opens in, with its saved transpose
  const opensIn = key && transposedKeyLabel(key, song.transpose ?? 0);
  return [song.duration !== undefined && formatTime(song.duration), opensIn]
    .filter(Boolean)
    .join(' · ');
}

export function SongRow({ song, onChange, onDelete }: Props) {
  const [mode, setMode] = useState<'view' | 'rename' | 'delete'>('view');
  const [title, setTitle] = useState(song.title);
  const [error, setError] = useState<string | null>(null);

  const row = useRef<HTMLLIElement>(null);

  const fail = (reason: Error) => setError(reason.message);

  /** Back to the plain row. The control that had focus goes with its form, so focus moves to the menu that returns. */
  const backToView = () => {
    flushSync(() => setMode('view'));
    row.current!.querySelector<HTMLElement>('.menu > summary')!.focus();
  };

  const rename = (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    updateSong(song.id, { title: title.trim() }).then((updated) => {
      onChange(updated);
      backToView();
    }, fail);
  };

  const remove = () => {
    setError(null);
    deleteSong(song.id).then(() => onDelete(song.id), fail);
  };

  const summary = (
    <>
      <span className="song-name">{song.title}</span>
      <span className="song-details">{details(song)}</span>
    </>
  );

  return (
    <li className={`song ${song.status}`} ref={row}>
      {mode === 'rename' ? (
        <form className="song-main" onSubmit={rename}>
          <input
            aria-label="Song title"
            autoFocus
            value={title}
            onChange={(event) => setTitle(event.target.value)}
          />
          <button type="submit" className="primary" disabled={!title.trim()}>
            Save
          </button>
          <button type="button" onClick={backToView}>
            Cancel
          </button>
        </form>
      ) : song.status !== 'error' ? (
        <Link className="song-main" href={songPath(song.id)}>
          {summary}
        </Link>
      ) : (
        <div className="song-main">{summary}</div>
      )}

      {mode === 'view' && (
        <Menu label="…" ariaLabel={`Actions for ${song.title}`}>
          <button
            type="button"
            onClick={() => {
              setTitle(song.title);
              setMode('rename');
            }}
          >
            Rename
          </button>
          <button type="button" onClick={() => setMode('delete')}>
            Delete
          </button>
        </Menu>
      )}
      {mode === 'delete' && (
        <div className="song-actions">
          <span>Delete this song?</span>
          <button type="button" className="danger" onClick={remove}>
            Delete
          </button>
          <button type="button" autoFocus onClick={backToView}>
            Keep
          </button>
        </div>
      )}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </li>
  );
}
