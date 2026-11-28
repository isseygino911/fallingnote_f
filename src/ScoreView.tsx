import { useEffect, useReducer, useState } from 'react';
import type { VerovioToolkit } from 'verovio/esm';
import { audioUrl, getScore, getTimemap } from './api.ts';
import { AudioClock } from './clock/audioClock.ts';
import { SPEEDS } from './clock/clock.ts';
import { downloadPdf } from './pdf.ts';
import { Remake } from './Remake.tsx';
import { playerHref } from './routes.ts';
import { Score } from './Score.tsx';
import { SeekBar } from './SeekBar.tsx';
import type { Anchor } from './timemap.ts';
import { loadVerovio } from './verovio.ts';

interface LoadedScore {
  /** has the MusicXML loaded */
  toolkit: VerovioToolkit;
  anchors: Anchor[];
  /** makes the PDF, which is laid out apart from the pages on screen */
  savePdf: (title: string) => Promise<void>;
}

interface Props {
  songId: string;
  title: string;
  onRemade: () => void;
}

/** Fetches a ready score and Verovio, then hands over to the playback view. */
export function ScoreView({ songId, title, onRemade }: Props) {
  const [score, setScore] = useState<LoadedScore | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    let toolkit: VerovioToolkit | undefined;
    Promise.all([getScore(songId), getTimemap(songId), loadVerovio()])
      .then(([musicXml, anchors, createToolkit]) => {
        if (cancelled) return;
        toolkit = createToolkit();
        if (!toolkit.loadData(musicXml)) throw new Error('the MusicXML could not be read');
        setScore({ toolkit, anchors, savePdf: (title) => downloadPdf(createToolkit, musicXml, title) });
      })
      .catch((reason: Error) => {
        if (!cancelled) setError(reason.message);
      });
    return () => {
      cancelled = true;
      toolkit?.destroy();
    };
  }, [songId]);

  if (score) return <Playback songId={songId} title={title} score={score} onRemade={onRemade} />;
  return (
    <main className="notice">
      {error ? (
        <>
          <p role="alert">Could not show the score: {error}</p>
          <Remake songId={songId} onRemade={onRemade} />
        </>
      ) : (
        <>
          <p role="status">Loading the score…</p>
          <progress aria-label="Loading the score" />
        </>
      )}
    </main>
  );
}

function PdfButton({ save }: { save: () => Promise<void> }) {
  const [state, setState] = useState<'idle' | 'busy' | 'failed'>('idle');
  return (
    <>
      <button
        type="button"
        disabled={state === 'busy'}
        onClick={() => {
          setState('busy');
          save().then(
            () => setState('idle'),
            () => setState('failed'),
          );
        }}
      >
        {state === 'busy' ? 'Making PDF…' : 'Download PDF'}
      </button>
      {state === 'failed' && (
        <p className="error" role="alert">
          Could not make the PDF.
        </p>
      )}
    </>
  );
}

function Playback({ songId, title, score, onRemade }: Props & { score: LoadedScore }) {
  const [clock, setClock] = useState<AudioClock | null>(null);
  // the clock owns play state and the recording's length; it asks for a re-render when either changes
  const [, rerender] = useReducer((n: number) => n + 1, 0);
  const [speed, setSpeed] = useState(1);

  useEffect(() => {
    const created = new AudioClock(audioUrl(songId), rerender);
    setClock(created);
    return () => created.dispose();
  }, [songId]);

  if (!clock) return null;

  const playing = clock.isPlaying();
  // Safari on iPad may not read the recording before the first tap; the last anchor is close enough until then
  const duration = clock.duration() ?? score.anchors[score.anchors.length - 1][1];

  return (
    <div className="sheet">
      <header className="bar">
        <a className="button" href={playerHref(songId)} aria-label="Back to the player">
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M15 5l-7 7 7 7" />
          </svg>
        </a>
        <h1 className="song-title">{title}</h1>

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

        <SeekBar clock={clock} duration={duration} />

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

        <PdfButton save={() => score.savePdf(title)} />
        <Remake songId={songId} onRemade={onRemade} />
        {clock.failed() && (
          <p className="error" role="alert">
            Could not load the recording.
          </p>
        )}
      </header>

      <Score toolkit={score.toolkit} anchors={score.anchors} clock={clock} />
    </div>
  );
}
