import type { DragEvent, FormEvent } from 'react';
import { useEffect, useState } from 'react';
import type { SongMeta } from '../shared/types.ts';
import { addSongFromFile, addSongFromUrl, getSong, listSongs } from '../api.ts';
import { transposeSheetHref } from '../routes.ts';
import { SongRow } from './SongRow.tsx';

const POLL_MS = 1500;

const isProcessing = (song: SongMeta) => song.status !== 'ready' && song.status !== 'error';

export function Library() {
  const [songs, setSongs] = useState<SongMeta[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [url, setUrl] = useState('');
  const [adding, setAdding] = useState(false);
  const [addError, setAddError] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);

  useEffect(() => {
    listSongs().then(setSongs, (reason: Error) => setLoadError(reason.message));
  }, []);

  const replaceSong = (updated: SongMeta) =>
    setSongs((current) => current && current.map((song) => (song.id === updated.id ? updated : song)));
  const removeSong = (id: string) =>
    setSongs((current) => current && current.filter((song) => song.id !== id));

  const processingIds = (songs ?? []).filter(isProcessing).map((song) => song.id).join(',');
  useEffect(() => {
    if (!processingIds) return;
    const timer = window.setInterval(() => {
      // a failed poll is retried on the next tick
      for (const id of processingIds.split(',')) getSong(id).then(replaceSong, () => {});
    }, POLL_MS);
    return () => window.clearInterval(timer);
  }, [processingIds]);

  const add = (request: Promise<SongMeta>) => {
    setAdding(true);
    setAddError(null);
    request
      .then(
        (created) => {
          setSongs((current) => [created, ...(current ?? [])]);
          setUrl('');
        },
        (reason: Error) => setAddError(reason.message),
      )
      .finally(() => setAdding(false));
  };

  const submitUrl = (event: FormEvent) => {
    event.preventDefault();
    if (url.trim()) add(addSongFromUrl(url.trim()));
  };

  const drop = (event: DragEvent) => {
    event.preventDefault();
    setDragging(false);
    const file = event.dataTransfer.files[0];
    if (file) add(addSongFromFile(file));
  };

  return (
    <main className="library">
      <h1>I MADE THIS CAUSE I REFUSED TO PAY!!!!</h1>

      <section
        className={dragging ? 'add dragging' : 'add'}
        aria-label="Add a song"
        onDragOver={(event) => {
          event.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={drop}
      >
        <form onSubmit={submitUrl}>
          <input
            type="url"
            aria-label="YouTube link"
            placeholder="Paste a YouTube link to a solo piano video"
            value={url}
            onChange={(event) => setUrl(event.target.value)}
          />
          <button type="submit" className="primary" disabled={adding || !url.trim()}>
            Add
          </button>
        </form>
        <p className="add-file">
          or drop an audio or video file here, or
          <label className="button">
            Choose a file
            <input
              type="file"
              accept="audio/*,video/*"
              className="visually-hidden"
              disabled={adding}
              onChange={(event) => {
                const file = event.target.files?.[0];
                if (file) add(addSongFromFile(file));
                event.target.value = '';
              }}
            />
          </label>
        </p>
        {addError && (
          <p className="error" role="alert">
            Could not add the song: {addError}
          </p>
        )}
      </section>

      {loadError && (
        <p className="error" role="alert">
          Could not load the library: {loadError}
        </p>
      )}
      {songs?.length === 0 && <p className="empty">No songs yet. Add one above to start practising.</p>}
      {songs && songs.length > 0 && (
        <ul className="songs">
          {songs.map((song) => (
            <SongRow key={song.id} song={song} onChange={replaceSong} onDelete={removeSong} />
          ))}
        </ul>
      )}

      <a className="button" href={transposeSheetHref()}>
        Transpose a sheet
      </a>

      <footer>Piano sound: Salamander Grand Piano by Alexander Holm, CC BY 3.0.</footer>
    </main>
  );
}
