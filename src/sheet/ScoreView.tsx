import { useEffect, useReducer, useState } from 'react';
import type { VerovioToolkit } from 'verovio/esm';
import { getScore, getTimemap } from '../api/sheets.ts';
import { audioUrl } from '../api/songs.ts';
import { AudioClock } from '../clock/audioClock.ts';
import { SPEEDS } from '../clock/clock.ts';
import { DrawingLoader } from '../loaders/Loader.tsx';
import { Menu } from '../Menu.tsx';
import { songPath } from '../routes.ts';
import { SeekBar } from '../SeekBar.tsx';
import { SongHeader } from '../SongHeader.tsx';
import { downloadPdf } from './pdf.ts';
import { Remake } from './Remake.tsx';
import { SaveButton } from './SaveButton.tsx';
import { Score } from './Score.tsx';
import { SheetNotice } from './SheetNotice.tsx';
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
  /** where playback starts, in seconds */
  startAt: number;
  onRemade: () => void;
}

/** Fetches a ready score and Verovio, then hands over to the playback view. */
export function ScoreView({ songId, title, startAt, onRemade }: Props) {
  const [score, setScore] = useState<LoadedScore | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [remakeError, setRemakeError] = useState<string | null>(null);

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

  if (score) return <Playback songId={songId} title={title} startAt={startAt} score={score} onRemade={onRemade} />;
  if (!error) return <Drawing songId={songId} title={title} startAt={startAt} />;
  return (
    <SheetNotice songId={songId} title={title} time={startAt}>
      <p role="alert">Could not show the score: {error}</p>
      <Remake songId={songId} onRemade={onRemade} onError={setRemakeError} />
      {remakeError && (
        <p className="error" role="alert">
          {remakeError}
        </p>
      )}
    </SheetNotice>
  );
}

/** The page Sheet showed while the score was made, carried on until the pages can be drawn. */
function Drawing({ songId, title, startAt }: Pick<Props, 'songId' | 'title' | 'startAt'>) {
  return (
    <SheetNotice songId={songId} title={title} time={startAt} layout="loading">
      <DrawingLoader />
    </SheetNotice>
  );
}

function Playback({ songId, title, startAt, score, onRemade }: Props & { score: LoadedScore }) {
  // the recording's length is not known yet; the last anchor is close enough until it is
  const scoreEnd = score.anchors[score.anchors.length - 1][1];
  const [clock, setClock] = useState<AudioClock | null>(null);
  // the clock owns play state and the recording's length; it asks for a re-render when either changes
  const [, rerender] = useReducer((n: number) => n + 1, 0);
  const [speed, setSpeed] = useState(1);
  const [remakeError, setRemakeError] = useState<string | null>(null);

  useEffect(() => {
    const created = new AudioClock(audioUrl(songId), rerender);
    created.seek(Math.min(startAt, scoreEnd));
    setClock(created);
    return () => created.dispose();
  }, [songId, startAt, scoreEnd]);

  if (!clock) return <Drawing songId={songId} title={title} startAt={startAt} />;

  const playing = clock.isPlaying();
  // Safari on iPad may not read the recording before the first tap
  const duration = clock.duration() ?? scoreEnd;

  return (
    <>
      <SongHeader title={title} current="sheet" otherHref={() => songPath(songId, clock.now())} />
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

        <SaveButton kind="PDF" save={() => score.savePdf(title)} />
        <Menu label="More">
          <Remake songId={songId} onRemade={onRemade} onError={setRemakeError} />
        </Menu>
        {clock.failed() && (
          <p className="error" role="alert">
            Could not load the recording.
          </p>
        )}
        {remakeError && (
          <p className="error" role="alert">
            {remakeError}
          </p>
        )}
      </div>

      <Score toolkit={score.toolkit} anchors={score.anchors} clock={clock} />
    </>
  );
}
