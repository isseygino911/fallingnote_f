import { useState } from 'react';
import * as Tone from 'tone';
import { Icon } from '../Icon.tsx';
import { Menu } from '../Menu.tsx';
import type { PadSound } from './drumKits.ts';
import { download, songMidi, songMp3, songWav } from './exportSong.ts';
import { EMPTY_LOOPS, deleteSong, loadOpenName, loadSongs, projectPrint, saveOpenName, saveSong } from './loopStore.ts';
import type { Looper } from './looper.ts';
import { midiProject } from './midiImport.ts';

/** The audio files the project is exported as, and what makes each. */
const AUDIO = { WAV: songWav, MP3: songMp3 } as const;
type Format = keyof typeof AUDIO;

/**
 * The project's own bar, under the main menu: its name, Save, New and Open, a mark
 * while it has changes that are not saved, and its export as audio or MIDI.
 */
export function ProjectBar({ looper, pads }: { looper: Looper; pads: PadSound[] }) {
  const [songs, setSongs] = useState(() => loadSongs(localStorage));
  const [name, setName] = useState(() => loadOpenName(localStorage));
  /** the project as last saved, opened or started new; after a reload, as the project of its name was saved */
  const [kept, setKept] = useState(() => projectPrint(songs.find((song) => song.name === name)?.loops ?? EMPTY_LOOPS));
  const [rendering, setRendering] = useState<{
    format: Format;
    failed: boolean;
  } | null>(null);
  const [importFailed, setImportFailed] = useState(false);
  const title = name.trim();
  const file = title || 'project';
  const empty = !looper.layers.length;
  const edited = !empty && projectPrint(looper.snapshot()) !== kept;
  /** The project on the page is the saved one `as`, or a new one. */
  const keep = (as: string) => {
    setKept(projectPrint(looper.snapshot()));
    saveOpenName(localStorage, as);
  };
  /** Whether to go on with what loses the changes not saved. */
  const mayDiscard = (what: string) => !edited || confirm(`${what} Changes to this project that are not saved are lost.`);
  const save = () => {
    setSongs(saveSong(localStorage, title, looper.snapshot()));
    keep(title);
  };
  const render = async (format: Format) => {
    // Play stops: the render takes Tone's clock while its sounds load
    looper.stopAll();
    setRendering({ format, failed: false });
    try {
      download(await AUDIO[format](looper, pads), `${file}.${format.toLowerCase()}`);
      setRendering(null);
    } catch {
      setRendering({ format, failed: true });
    }
  };
  const busy = rendering !== null && !rendering.failed;
  /** Opens a MIDI file as a new project named after it. */
  const importMidi = async (file: File) => {
    const project = midiProject(new Uint8Array(await file.arrayBuffer()), Tone.getTransport().PPQ);
    setImportFailed(!project);
    if (!project || !mayDiscard(`Open “${file.name}”?`)) return;
    looper.stopAll();
    looper.restore(project);
    setName(file.name.replace(/\.midi?$/i, ''));
    // not saved yet: it shows as Edited until it is
    saveOpenName(localStorage, '');
  };
  return (
    <section className="bar project" aria-label="Project">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          save();
        }}
      >
        <label className="field">
          Project
          <input
            aria-label="Project name"
            placeholder="Untitled project"
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
        </label>
        {edited && (
          <span className="project-edited" data-tip="This project has changes that are not saved">
            Edited
          </span>
        )}
        <button
          type="submit"
          aria-label="Save the project"
          disabled={!title || empty}
          data-tip={
            empty
              ? 'Record a track first, then save the project'
              : !title
                ? 'Name the project to save it'
                : songs.some((song) => song.name === title)
                  ? `Save over “${title}”`
                  : 'Save these tracks as a project in this browser'
          }
        >
          <Icon name="save" />
        </button>
      </form>
      <button
        type="button"
        aria-label="New project"
        disabled={empty}
        data-tip="New: clear the tracks and start an empty project"
        onClick={() => {
          if (!mayDiscard('Start a new project?')) return;
          looper.stopAll();
          looper.restore(EMPTY_LOOPS);
          setName('');
          keep('');
        }}
      >
        <Icon name="new" />
      </button>
      <Menu
        label={
          <>
            <Icon name="open" />
            {songs.length > 0 && songs.length}
          </>
        }
        ariaLabel="Open a saved project"
        tip="Open one of your saved projects"
      >
        {songs.length ? (
          <ul className="saved-songs" aria-label="Saved projects">
            {songs.map((song) => (
              <li key={song.name} aria-current={song.name === title || undefined}>
                <button
                  type="button"
                  data-closes
                  data-tip="Open: the tracks on the page give way to this project's"
                  onClick={() => {
                    if (!mayDiscard(`Open “${song.name}”?`)) return;
                    looper.stopAll();
                    looper.restore(song.loops);
                    setName(song.name);
                    keep(song.name);
                  }}
                >
                  {song.name}
                </button>
                <button
                  type="button"
                  aria-label={`Delete ${song.name}`}
                  data-tip="Delete this project"
                  onClick={() => setSongs(deleteSong(localStorage, song.name))}
                >
                  <Icon name="trash" />
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="menu-note">No saved projects yet. Name your project and press Save.</p>
        )}
        <label className="button import-midi" data-tip="Open a MIDI file (.mid) as a project: a track for each of its instruments">
          <Icon name="open" />
          Import MIDI…
          <input
            type="file"
            className="visually-hidden"
            accept=".mid,.midi,audio/midi"
            onChange={(e) => {
              const [file] = e.target.files ?? [];
              // the same file can be picked again
              e.target.value = '';
              if (file) importMidi(file);
            }}
          />
        </label>
        {importFailed && (
          <p className="menu-note error" role="alert">
            That file could not be read as MIDI.
          </p>
        )}
      </Menu>
      <div className="group project-export" role="group" aria-label="Export the project">
        {(Object.keys(AUDIO) as Format[]).map((format) => {
          const mine = rendering?.format === format ? rendering : null;
          return (
            <button
              key={format}
              type="button"
              disabled={empty || busy}
              data-tip={
                mine?.failed
                  ? 'A sound failed to load, so the project could not be rendered. Try again.'
                  : `Export the whole project as audio (${format}): every track that is not muted, from bar 1 to the end`
              }
              onClick={() => render(format)}
            >
              <Icon name="download" />
              {mine ? (mine.failed ? `${format} failed` : 'Rendering…') : format}
            </button>
          );
        })}
        <button
          type="button"
          disabled={empty}
          data-tip="Export the whole project as MIDI notes, to open in GarageBand, Logic or another music app"
          onClick={() => download(songMidi(looper), `${file}.mid`)}
        >
          <Icon name="download" />
          MIDI
        </button>
      </div>
    </section>
  );
}
