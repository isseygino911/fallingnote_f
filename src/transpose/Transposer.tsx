import { useEffect, useMemo, useRef, useState } from 'react';
import { DrawingCover } from '../loaders/Loader.tsx';
import { stackPages } from '../sheet/pages.ts';
import { downloadPdf } from '../sheet/pdf.ts';
import { SaveButton } from '../sheet/SaveButton.tsx';
import { loadVerovio, openScore } from '../sheet/verovio.ts';
import { downloadMei } from './mei.ts';
import type { Direction, Key } from './key.ts';
import { KEYS, keyAtSemitones, keyName, semitonesBetween, transposeInterval } from './key.ts';
import type { Clef } from './musicxml.ts';
import { keyFromMusicXml, partsOf, withClefs, withParts, withTitle } from './musicxml.ts';

const TITLE_DEBOUNCE_MS = 400;
const MIN_STEP = -5;
const MAX_STEP = 6;
const MAX_OCTAVES = 2;
const DIRECTIONS: { value: Direction; label: string }[] = [
  { value: 'nearest', label: 'Nearest' },
  { value: 'up', label: 'Up' },
  { value: 'down', label: 'Down' },
];

const CLEF_LABELS: Record<Clef | 'other', string> = { treble: 'Treble clef', bass: 'Bass clef', other: 'Clef as written' };

interface Props {
  /** MusicXML of the sheet as it was read */
  musicXml: string;
  /** the first file's name without its extension */
  initialTitle: string;
  fromMidi: boolean;
  onNew: () => void;
}

const signed = (n: number) => (n > 0 ? `+${n}` : n < 0 ? `−${-n}` : '0');

/** What the chosen key change does, in words: "Down 5 semitones (−P4)". */
function describe(semitones: number, interval: string): string {
  if (semitones === 0) return 'The key stays as it is.';
  const size = `${Math.abs(semitones)} semitone${Math.abs(semitones) === 1 ? '' : 's'}`;
  return `${semitones > 0 ? 'Up' : 'Down'} ${size} (${interval.replace('-', '−')})`;
}

/** The sheet in its new key, redrawn from a fresh toolkit whenever the interval or title changes. */
function Preview({ musicXml, transpose }: { musicXml: string; transpose: string }) {
  const pages = useRef<HTMLDivElement>(null);
  const [error, setError] = useState<string | null>(null);
  const [drawn, setDrawn] = useState(false);

  useEffect(() => {
    let cancelled = false;
    let stop: (() => void) | undefined;
    let destroy: (() => void) | undefined;
    setError(null);
    loadVerovio()
      .then((createToolkit) => {
        if (cancelled) return;
        // the previous pages stay on screen until these replace them
        const toolkit = openScore(createToolkit, musicXml, { transpose });
        destroy = () => toolkit.destroy();
        stop = stackPages(pages.current!, toolkit, () => setDrawn(true));
      })
      .catch((reason: Error) => {
        if (!cancelled) setError(reason.message);
      });
    return () => {
      cancelled = true;
      stop?.();
      destroy?.();
    };
  }, [musicXml, transpose]);

  return (
    <main className="score-scroll">
      {error && (
        <p className="error" role="alert">
          Could not show the score: {error}
        </p>
      )}
      <DrawingCover drawn={drawn || error !== null} />
      <div className="pages" ref={pages} />
    </main>
  );
}

/** The loaded sheet: pick the new key, see it, download it. */
export function Transposer({ musicXml, initialTitle, fromMidi, onNew }: Props) {
  const [title, setTitle] = useState(initialTitle);
  const [debouncedTitle, setDebouncedTitle] = useState(initialTitle);
  const [from, setFrom] = useState(() => keyFromMusicXml(musicXml));
  const [to, setTo] = useState(from);
  const [direction, setDirection] = useState<Direction>('nearest');
  const [octaves, setOctaves] = useState(0);
  const parts = useMemo(() => partsOf(musicXml), [musicXml]);
  const [shown, setShown] = useState(() => new Set(parts.map((part) => part.id)));
  // only the staves moved to another clef than the one they were written in
  const [clefs, setClefs] = useState<Record<string, (Clef | undefined)[]>>({});

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedTitle(title), TITLE_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [title]);

  const interval = transposeInterval(from, to, direction, octaves);
  const step = semitonesBetween(from, to, 'nearest');
  const fileTitle = title || 'sheet';
  // the downloads follow the title as typed; the preview waits for a pause in the typing
  const arranged = useMemo(() => withClefs(withParts(musicXml, shown), clefs), [musicXml, shown, clefs]);
  const source = useMemo(() => withTitle(arranged, title), [arranged, title]);
  const previewSource = useMemo(() => withTitle(arranged, debouncedTitle), [arranged, debouncedTitle]);

  const changeFrom = (key: Key) => {
    setFrom(key);
    setTo({ fifths: to.fifths, mode: key.mode });
  };
  const moveStep = (n: number) => {
    setTo(keyAtSemitones(from, n));
    setDirection('nearest');
  };
  const togglePart = (id: string) => {
    const next = new Set(shown);
    if (!next.delete(id)) next.add(id);
    setShown(next);
  };
  const changeClef = (id: string, staff: number, written: Clef | 'other', clef: Clef | 'other') => {
    const staves = [...(clefs[id] ?? [])];
    staves[staff] = clef === written || clef === 'other' ? undefined : clef;
    setClefs({ ...clefs, [id]: staves });
  };
  const keyOption = (key: Key) => (
    <option key={`${key.mode}${key.fifths}`} value={`${key.mode}${key.fifths}`}>
      {keyName(key)}
    </option>
  );
  const keyOf = (value: string) => KEYS.find((key) => `${key.mode}${key.fifths}` === value)!;

  return (
    <div className="editor">
      <h1 className="visually-hidden">Transpose a sheet</h1>
      <aside className="panel">
        <label className="field">
          Title
          <input type="text" value={title} onChange={(e) => setTitle(e.target.value)} />
        </label>

        <section>
          <h2>Key</h2>
          <div className="pair">
            <label className="field">
              From
              <select value={`${from.mode}${from.fifths}`} onChange={(e) => changeFrom(keyOf(e.target.value))}>
                {KEYS.map(keyOption)}
              </select>
            </label>
            <label className="field">
              To
              <select value={`${to.mode}${to.fifths}`} onChange={(e) => setTo(keyOf(e.target.value))}>
                {KEYS.filter((key) => key.mode === from.mode).map(keyOption)}
              </select>
            </label>
          </div>
          <div className="field" role="group" aria-label="Semitones">
            Semitones
            <span className="stepper">
              <button type="button" aria-label="One semitone down" disabled={step <= MIN_STEP} onClick={() => moveStep(step - 1)}>
                −
              </button>
              <output>{signed(step)}</output>
              <button type="button" aria-label="One semitone up" disabled={step >= MAX_STEP} onClick={() => moveStep(step + 1)}>
                +
              </button>
            </span>
          </div>
          <div className="field" role="group" aria-label="Direction">
            Direction
            <span className="segments">
              {DIRECTIONS.map(({ value, label }) => (
                <button
                  key={value}
                  type="button"
                  className={value === direction ? 'primary' : undefined}
                  aria-pressed={value === direction}
                  onClick={() => setDirection(value)}
                >
                  {label}
                </button>
              ))}
            </span>
          </div>
          <p className="summary" role="status">
            {describe(semitonesBetween(from, to, direction, octaves), interval)}
          </p>
        </section>

        <section>
          <h2 id="octave">Octave</h2>
          <span className="stepper" role="group" aria-labelledby="octave">
            <button type="button" aria-label="One octave down" disabled={octaves <= -MAX_OCTAVES} onClick={() => setOctaves(octaves - 1)}>
              −
            </button>
            <output>{signed(octaves)}</output>
            <button type="button" aria-label="One octave up" disabled={octaves >= MAX_OCTAVES} onClick={() => setOctaves(octaves + 1)}>
              +
            </button>
          </span>
        </section>

        <section>
          <h2>Parts</h2>
          {parts.map((part) => (
            <div className={part.clefs.length > 1 ? 'part staves' : 'part'} key={part.id}>
              <label>
                <input
                  type="checkbox"
                  checked={shown.has(part.id)}
                  // a sheet with no parts is nothing to show
                  disabled={shown.has(part.id) && shown.size === 1}
                  onChange={() => togglePart(part.id)}
                />
                {part.name}
              </label>
              {part.clefs.map((written, staff) => (
                <select
                  key={staff}
                  aria-label={part.clefs.length > 1 ? `${part.name} staff ${staff + 1} clef` : `${part.name} clef`}
                  value={clefs[part.id]?.[staff] ?? written}
                  disabled={!shown.has(part.id)}
                  onChange={(e) => changeClef(part.id, staff, written, e.target.value as Clef | 'other')}
                >
                  {(['treble', 'bass', 'other'] as const)
                    .filter((clef) => clef !== 'other' || written === 'other')
                    .map((clef) => (
                      <option key={clef} value={clef}>
                        {CLEF_LABELS[clef]}
                      </option>
                    ))}
                </select>
              ))}
            </div>
          ))}
        </section>

        {fromMidi && <p className="note-line">A MIDI file becomes a two-staff piano score.</p>}

        <section className="download">
          <h2>Download</h2>
          <SaveButton
            kind="PDF"
            primary
            save={async () => downloadPdf(await loadVerovio(), source, fileTitle, { transpose: interval })}
          />
          <SaveButton kind="MEI" save={async () => downloadMei(await loadVerovio(), source, fileTitle, { transpose: interval })} />
          <button type="button" onClick={onNew}>
            New sheet
          </button>
        </section>
      </aside>

      <Preview musicXml={previewSource} transpose={interval} />
    </div>
  );
}
