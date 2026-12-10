import { useEffect, useMemo, useReducer, useState } from 'react';
import * as Tone from 'tone';
import { notesToMidi } from '../shared/midi.ts';
import type { Key, NotesFile, SongMeta } from '../shared/types.ts';
import { audioUrl, getNotes, getSong, updateSong } from '../api/songs.ts';
import type { LoopPoints } from '../clock/clock.ts';
import { SPEEDS, loopFromPoints, setLoopPoint } from '../clock/clock.ts';
import { PlayerClock } from '../clock/playerClock.ts';
import { AppNav } from '../AppNav.tsx';
import { formatTime } from '../format.ts';
import { KeyboardLoader } from '../loaders/Loader.tsx';
import { Menu } from '../Menu.tsx';
import { loadLoops, saveLoops, saveOpenName } from '../play/loopStore.ts';
import { midiProject } from '../play/midiImport.ts';
import { Link, navigate } from '../router.ts';
import { LIBRARY_PATH, PLAY_PATH, sheetPath, timeFromSearch } from '../routes.ts';
import { SeekBar } from '../SeekBar.tsx';
import { SongHeader } from '../SongHeader.tsx';
import { KeyEditor } from './KeyEditor.tsx';
import { NoteCanvas } from './NoteCanvas.tsx';
import { HAND_COLOR } from './handColors.ts';
import { latestSaver } from './latestSaver.ts';
import { MAX_TRANSPOSE, MIN_TRANSPOSE, midiFilename, transposeLabel } from './transposeLabel.ts';

const POLL_MS = 1000;

/** what the backend is doing with a song that is not ready yet */
const MAKING = {
  queued: 'Waiting for another song',
  downloading: 'Downloading audio',
  transcribing: 'Transcribing notes',
};

const SOUND_STATUS = {
  loading: 'Loading piano…',
  ready: 'Sampled piano',
  error: 'Piano samples failed to load',
};

function downloadMidi(title: string, notes: NotesFile['notes'], offset: number) {
  // copied because Blob wants a view over a plain ArrayBuffer
  const bytes = new Uint8Array(notesToMidi(notes, offset));
  const url = URL.createObjectURL(new Blob([bytes], { type: 'audio/midi' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = midiFilename(title, offset);
  link.click();
  // Safari can drop a download whose URL is revoked in the same task as the click
  setTimeout(() => URL.revokeObjectURL(url), 0);
}

/**
 * Opens the song in the Studio as a project of one track named after it, to add tracks to and
 * change: its notes as the player plays them, `semitones` up or down. It takes the place of the
 * project open there, so that is asked first.
 */
function openInStudio(title: string, notes: NotesFile['notes'], semitones: number) {
  const project = midiProject(notesToMidi(notes, semitones), Tone.getTransport().PPQ);
  if (!project) return;
  if (loadLoops(localStorage).layers.length && !confirm(`Open “${title}” in the Studio? The project open there is replaced; save it first to keep it.`)) return;
  saveLoops(localStorage, { ...project, layers: project.layers.map((layer) => ({ ...layer, name: title })) });
  saveOpenName(localStorage, title);
  navigate(PLAY_PATH);
}

/** Follows a song until it is made, then plays it. */
export function Player({ songId }: { songId: string }) {
  const [meta, setMeta] = useState<SongMeta | null>(null);
  const [song, setSong] = useState<NotesFile | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    let timer: number | undefined;
    const fail = (reason: Error) => {
      if (!cancelled) setError(`Could not open this song: ${reason.message}`);
    };
    // only once the song has been seen: a poll that fails is retried on the next tick
    const poll = () => {
      if (cancelled) return;
      timer = window.setTimeout(() => getSong(songId).then(follow, poll), POLL_MS);
    };
    const follow = (next: SongMeta) => {
      if (cancelled) return;
      setMeta(next);
      if (next.status === 'error') {
        setError(`Could not make this song: ${next.error ?? 'unknown error'}`);
      } else if (next.status === 'ready') {
        getNotes(songId).then((notes) => {
          if (!cancelled) setSong(notes);
        }, fail);
      } else {
        poll();
      }
    };
    getSong(songId).then(follow, fail);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [songId]);

  const back = (
    <Link className="button" href={LIBRARY_PATH}>
      Back to songs
    </Link>
  );

  if (error) {
    return (
      <>
        <AppNav current={null} />
        <main className="notice">
          <p role="alert">{error}</p>
          {back}
        </main>
      </>
    );
  }
  if (meta && song) return <PlayerView meta={meta} song={song} onMeta={setMeta} />;
  if (meta && meta.status !== 'ready' && meta.status !== 'error') {
    return (
      <main className="loading">
        <KeyboardLoader progress={meta.progress ?? 0} status={MAKING[meta.status]} />
        {back}
      </main>
    );
  }
  return (
    <>
      <AppNav current={null} />
      <main className="notice">
        <p>Loading song…</p>
      </main>
    </>
  );
}

interface ViewProps {
  meta: SongMeta;
  song: NotesFile;
  onMeta: (meta: SongMeta) => void;
}

function PlayerView({ meta, song, onMeta }: ViewProps) {
  const [clock, setClock] = useState<PlayerClock | null>(null);
  // the clock owns play and sample state; it asks for a re-render when either changes
  const [, rerender] = useReducer((n: number) => n + 1, 0);
  const [speed, setSpeed] = useState(1);
  const [points, setPoints] = useState<LoopPoints>({ a: null, b: null });
  // a song opens at the transpose it was last left at
  const [transpose, setTranspose] = useState(meta.transpose ?? 0);
  const [showNames, setShowNames] = useState(false);
  const [editingKey, setEditingKey] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  useEffect(() => {
    const created = new PlayerClock(audioUrl(meta.id), song, meta.transpose ?? 0, rerender);
    // a link from the sheet music carries the position it was left at
    created.seek(Math.min(timeFromSearch(location.search), song.duration));
    setClock(created);
    return () => created.dispose();
    // meta.transpose is only where the song starts; later steps go to the clock directly
  }, [meta.id, song]);

  const saveTranspose = useMemo(
    () =>
      latestSaver(
        (semitones: number) => updateSong(meta.id, { transpose: semitones }),
        (reason) => setSaveError(`Could not save the transpose: ${reason.message}`),
      ),
    [meta.id],
  );

  if (!clock) return null;

  // a ready song always has a detected key
  const sourceKey = meta.keyOverride ?? meta.detectedKey!;
  const playing = clock.isPlaying();
  const sampleState = clock.sampleState();

  const applyPoints = (next: LoopPoints) => {
    setPoints(next);
    clock.setLoop(loopFromPoints(next));
  };

  const stepTranspose = (delta: number) => {
    const next = Math.min(MAX_TRANSPOSE, Math.max(MIN_TRANSPOSE, transpose + delta));
    setTranspose(next);
    clock.setTranspose(next);
    setSaveError(null);
    saveTranspose(next);
  };

  const saveKey = (keyOverride: Key | null) => {
    setSaveError(null);
    updateSong(meta.id, { keyOverride }).then(onMeta, (reason: Error) =>
      setSaveError(`Could not save the key: ${reason.message}`),
    );
  };

  return (
    <>
      <SongHeader title={meta.title} current="notes" otherHref={() => sheetPath(meta.id, clock.now())} />

      <div className="bar">
        <button
          type="button"
          className="primary"
          aria-label={playing ? 'Pause' : 'Play'}
          onClick={() => (playing ? clock.pause() : clock.play())}
        >
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d={playing ? 'M7 5h4v14H7zM13 5h4v14h-4z' : 'M8 5l11 7-11 7z'} />
          </svg>
        </button>

        <SeekBar clock={clock} duration={song.duration} points={points} />

        <select
          aria-label="Speed"
          value={speed}
          onChange={(e) => {
            const next = Number(e.target.value);
            setSpeed(next);
            clock.setSpeed(next);
          }}
        >
          {SPEEDS.map((option) => (
            <option key={option} value={option}>
              {option}×
            </option>
          ))}
        </select>

        <div className="group" role="group" aria-label="Loop section">
          <button
            type="button"
            className="loop-point"
            aria-pressed={points.a !== null}
            onClick={() => applyPoints(setLoopPoint(points, 'a', clock.now()))}
          >
            A{points.a !== null && ` ${formatTime(points.a)}`}
          </button>
          <button
            type="button"
            className="loop-point"
            aria-pressed={points.b !== null}
            onClick={() => applyPoints(setLoopPoint(points, 'b', clock.now()))}
          >
            B{points.b !== null && ` ${formatTime(points.b)}`}
          </button>
          <button
            type="button"
            disabled={points.a === null && points.b === null}
            onClick={() => applyPoints({ a: null, b: null })}
          >
            Clear
          </button>
        </div>

        <div className="group" role="group" aria-label="Transpose">
          <button
            type="button"
            aria-label="Transpose down a semitone"
            disabled={transpose === MIN_TRANSPOSE}
            onClick={() => stepTranspose(-1)}
          >
            −
          </button>
          <button
            type="button"
            className="transpose-label"
            aria-expanded={editingKey}
            title="Change the song's key"
            onClick={() => setEditingKey(!editingKey)}
          >
            {transposeLabel(sourceKey, transpose)}
          </button>
          <button
            type="button"
            aria-label="Transpose up a semitone"
            disabled={transpose === MAX_TRANSPOSE}
            onClick={() => stepTranspose(1)}
          >
            +
          </button>
        </div>

        <button type="button" aria-pressed={showNames} onClick={() => setShowNames(!showNames)}>
          Note names
        </button>

        <Menu label="More">
          <button
            type="button"
            data-closes
            onClick={() => downloadMidi(meta.title, song.notes, transpose)}
          >
            Download MIDI
          </button>
          <button type="button" data-closes onClick={() => openInStudio(meta.title, song.notes, transpose)}>
            Open in Studio
          </button>
          <ul className="legend" aria-label="Note colours">
            <li>
              <span className="swatch" style={{ background: HAND_COLOR.L.note }} />
              Left
            </li>
            <li>
              <span className="swatch" style={{ background: HAND_COLOR.R.note }} />
              Right
            </li>
          </ul>
          <p className="sound-status" role="status">
            {sampleState ? SOUND_STATUS[sampleState] : 'Original recording'}
          </p>
        </Menu>

        {editingKey && (
          <KeyEditor
            value={sourceKey}
            detected={meta.keyOverride && meta.detectedKey ? meta.detectedKey : null}
            onChange={saveKey}
          />
        )}
        {/* the status in More is out of sight while the menu is closed, and Play does nothing without samples */}
        {sampleState === 'error' && (
          <p className="error" role="alert">
            {SOUND_STATUS.error}
          </p>
        )}
        {saveError && (
          <p className="error" role="alert">
            {saveError}
          </p>
        )}
      </div>

      <NoteCanvas notes={song.notes} clock={clock} offset={transpose} showNames={showNames} />
    </>
  );
}
