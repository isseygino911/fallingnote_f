import { useState } from 'react';
import type { PadSound } from './drumKits.ts';
import { download, songMidi, songWav } from './exportSong.ts';
import { deleteSong, loadSongs, saveSong } from './loopStore.ts';
import type { Looper } from './looper.ts';

/**
 * Saves the loops as a named song, lists the saved songs to open again, and
 * downloads the song as audio or MIDI, named after it.
 */
export function Songs({ looper, pads }: { looper: Looper; pads: PadSound[] }) {
  const [songs, setSongs] = useState(() => loadSongs(localStorage));
  const [name, setName] = useState('');
  const [rendering, setRendering] = useState<'rendering' | 'failed' | null>(null);
  const title = name.trim();
  const file = title || 'song';
  const save = () => setSongs(saveSong(localStorage, title, looper.snapshot()));
  const renderWav = async () => {
    // Play stops: the render takes Tone's clock while its sounds load
    looper.stopAll();
    setRendering('rendering');
    try {
      download(await songWav(looper, pads), `${file}.wav`);
      setRendering(null);
    } catch {
      setRendering('failed');
    }
  };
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
      <div className="downloads" role="group" aria-label="Download the song">
        <button
          type="button"
          disabled={!looper.layers.length || rendering === 'rendering'}
          title={
            rendering === 'failed'
              ? 'A sound failed to load, so the song could not be rendered. Try again.'
              : 'Download the whole song as audio (WAV): every track that is not muted, from bar 1 to the end'
          }
          onClick={renderWav}
        >
          {rendering === 'rendering' ? 'Rendering…' : rendering === 'failed' ? 'WAV failed' : '↓ WAV'}
        </button>
        <button
          type="button"
          disabled={!looper.layers.length}
          title="Download the whole song as MIDI notes, to open in GarageBand, Logic or another music app"
          onClick={() => download(songMidi(looper), `${file}.mid`)}
        >
          ↓ MIDI
        </button>
      </div>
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
