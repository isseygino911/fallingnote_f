import { useState } from 'react';
import { Menu } from '../Menu.tsx';
import type { PadSound } from './drumKits.ts';
import { download, songMidi, songWav } from './exportSong.ts';
import { EMPTY_LOOPS, deleteSong, loadSongs, saveSong } from './loopStore.ts';
import type { Looper } from './looper.ts';

/**
 * Saves the loops as a named song, opens a saved song again, and downloads the
 * song as audio or MIDI, named after it.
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
    <section className="project" aria-label="Song">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          save();
        }}
      >
        <input aria-label="Song name" placeholder="Untitled song" value={name} onChange={(e) => setName(e.target.value)} />
        <button
          type="submit"
          disabled={!title || !looper.layers.length}
          title={
            !looper.layers.length
              ? 'Record a track first, then save it as a song'
              : !title
                ? 'Name the song to save it'
                : songs.some((song) => song.name === title)
                  ? `Save over “${title}”`
                  : 'Save these tracks as a song'
          }
        >
          Save
        </button>
      </form>
      <button
        type="button"
        disabled={!looper.layers.length}
        title="New: clear the tracks and start an empty song"
        onClick={() => {
          if (!confirm('Start a new song? Tracks you have not saved are lost.')) return;
          looper.stopAll();
          looper.restore(EMPTY_LOOPS);
          setName('');
        }}
      >
        New
      </button>
      <Menu label={`Open${songs.length ? ` (${songs.length})` : ''}`} ariaLabel="Open a saved song">
        {songs.length ? (
          <ul className="saved-songs" aria-label="Saved songs">
            {songs.map((song) => (
              <li key={song.name} aria-current={song.name === title || undefined}>
                <button
                  type="button"
                  data-closes
                  title="Open: the tracks on the page give way to this song's"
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
          <p className="menu-note">No saved songs yet. Name your song and press Save.</p>
        )}
      </Menu>
      <div className="group" role="group" aria-label="Download the song">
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
          <DownloadIcon />
          {rendering === 'rendering' ? 'Rendering…' : rendering === 'failed' ? 'WAV failed' : 'WAV'}
        </button>
        <button
          type="button"
          disabled={!looper.layers.length}
          title="Download the whole song as MIDI notes, to open in GarageBand, Logic or another music app"
          onClick={() => download(songMidi(looper), `${file}.mid`)}
        >
          <DownloadIcon />
          MIDI
        </button>
      </div>
    </section>
  );
}

function DownloadIcon() {
  return (
    <svg className="line-icon" viewBox="0 0 24 24" aria-hidden="true">
      <path d="M12 4v11M7 11l5 5 5-5M5 20h14" />
    </svg>
  );
}
