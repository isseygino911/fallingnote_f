import type { FormEvent } from 'react';
import { useState } from 'react';
import type { SongMeta } from '../shared/types.ts';
import { deleteSong, updateSong } from '../api.ts';
import { formatTime } from '../format.ts';
import { transposedKeyLabel } from '../player/transposeLabel.ts';
import { songHref } from '../routes.ts';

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

  const fail = (reason: Error) => setError(reason.message);

  const rename = (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    updateSong(song.id, { title: title.trim() }).then((updated) => {
      onChange(updated);
      setMode('view');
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
    <li className={`song ${song.status}`}>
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
          <button type="button" onClick={() => setMode('view')}>
            Cancel
          </button>
        </form>
      ) : song.status === 'ready' ? (
        <a className="song-main" href={songHref(song.id)}>
          {summary}
        </a>
      ) : (
        <div className="song-main">{summary}</div>
      )}

      {mode === 'view' && (
        <div className="song-actions">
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
        </div>
      )}
      {mode === 'delete' && (
        <div className="song-actions">
          <span>Delete this song?</span>
          <button type="button" className="danger" onClick={remove}>
            Delete
          </button>
          <button type="button" autoFocus onClick={() => setMode('view')}>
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
