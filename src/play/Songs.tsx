import { useState } from 'react';
import { deleteSong, loadSongs, saveSong } from './loopStore.ts';
import type { Looper } from './looper.ts';

/** Saves the loops as a named song, and lists the saved songs to open again. */
export function Songs({ looper }: { looper: Looper }) {
  const [songs, setSongs] = useState(() => loadSongs(localStorage));
  const [name, setName] = useState('');
  const title = name.trim();
  const save = () => setSongs(saveSong(localStorage, title, looper.snapshot()));
  return (
    <section className="songs" aria-label="Songs">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          save();
        }}
      >
        <input aria-label="Song name" placeholder="Song name" value={name} onChange={(e) => setName(e.target.value)} />
        <button
          type="submit"
          disabled={!title || !looper.layers.length}
          title={songs.some((song) => song.name === title) ? `Save over “${title}”` : 'Save these loops as a song'}
        >
          Save
        </button>
      </form>
      {songs.length ? (
        <ul aria-label="Saved songs">
          {songs.map((song) => (
            <li key={song.name} aria-current={song.name === title || undefined}>
              <button
                type="button"
                title="Open: the loops on the page give way to this song's"
                onClick={() => {
                  looper.stopAll();
                  looper.restore(song.loops);
                  setName(song.name);
                }}
              >
                {song.name}
              </button>
              <button
                type="button"
                aria-label={`Delete ${song.name}`}
                title="Delete this song"
                onClick={() => setSongs(deleteSong(localStorage, song.name))}
              >
                ×
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p>No saved songs yet.</p>
      )}
    </section>
  );
}
