import { useEffect, useRef, useState } from 'react';
import { convertFile } from '../api/convert.ts';
import { StaffRingLoader } from '../loaders/Loader.tsx';
import { picturesToPdf } from './pictures.ts';
import { Transposer } from './Transposer.tsx';

const ACCEPT = '.musicxml,.xml,.mxl,.mid,.midi,.pdf,.png,.jpg,.jpeg';
const PICTURE = /\.(png|jpe?g)$/i;
const MUSICXML = /\.(musicxml|xml)$/i;
const MIDI = /\.midi?$/i;

type Phase =
  | { step: 'choose' }
  | { step: 'reading'; progress: number }
  | { step: 'failed'; message: string }
  | { step: 'ready'; musicXml: string; title: string; fromMidi: boolean };

const stemOf = (name: string) => name.replace(/\.[^.]*$/, '');

/** The MusicXML of the files: read here for MusicXML, by the backend for anything else. */
async function readSheet(
  files: File[],
  signal: AbortSignal,
  onProgress: (fraction: number) => void,
): Promise<string> {
  const [first] = files;
  if (MUSICXML.test(first.name)) return first.text();
  // several pictures are the pages of one sheet
  if (files.length > 1) {
    return convertFile(await picturesToPdf(files), `${stemOf(first.name)}.pdf`, signal, onProgress);
  }
  return convertFile(first, first.name, signal, onProgress);
}

/** Add a sheet, wait while it is read, then hand it to the transposer. */
export function Transpose() {
  const [phase, setPhase] = useState<Phase>({ step: 'choose' });
  // the pictures added so far, in the order of the pages
  const [pictures, setPictures] = useState<File[]>([]);
  const [dragging, setDragging] = useState(false);
  const reading = useRef<AbortController | null>(null);

  const choosing = phase.step === 'choose';

  useEffect(() => {
    // a file dropped anywhere must not make the browser leave the page for it
    const keep = (event: Event) => event.preventDefault();
    // taken from the window, so that the main menu above the page is part of "anywhere"
    const drop = (event: DragEvent) => {
      event.preventDefault();
      if (!choosing) return;
      setDragging(false);
      add(Array.from(event.dataTransfer?.files ?? []));
    };
    window.addEventListener('dragover', keep);
    window.addEventListener('drop', drop);
    return () => {
      window.removeEventListener('dragover', keep);
      window.removeEventListener('drop', drop);
    };
  }, [choosing]);

  useEffect(() => () => reading.current?.abort(), []);

  const start = (files: File[]) => {
    const controller = new AbortController();
    reading.current = controller;
    setPhase({ step: 'reading', progress: 0 });
    const onProgress = (progress: number) => {
      // a cancelled request may still be reporting
      if (!controller.signal.aborted) setPhase({ step: 'reading', progress });
    };
    readSheet(files, controller.signal, onProgress).then(
      (musicXml) => {
        // the answer to a request that was cancelled in the meantime
        if (controller.signal.aborted) return;
        setPhase({ step: 'ready', musicXml, title: stemOf(files[0].name), fromMidi: MIDI.test(files[0].name) });
      },
      (reason: Error) => {
        if (!controller.signal.aborted) setPhase({ step: 'failed', message: reason.message });
      },
    );
  };

  const add = (added: File[]) => {
    // a file of any other type is the whole sheet, and starts at once
    const other = added.find((file) => !PICTURE.test(file.name));
    if (other) {
      setPictures([]);
      start([other]);
    } else {
      setPictures((list) => [...list, ...added]);
    }
  };

  const startOver = () => {
    setPictures([]);
    setPhase({ step: 'choose' });
  };

  if (phase.step === 'ready') {
    return (
      <Transposer
        musicXml={phase.musicXml}
        initialTitle={phase.title}
        fromMidi={phase.fromMidi}
        onNew={startOver}
      />
    );
  }
  if (phase.step === 'reading') {
    return (
      <main className="loading">
        <StaffRingLoader progress={phase.progress} status="Reading the sheet" />
        <button
          type="button"
          onClick={() => {
            reading.current?.abort();
            setPhase({ step: 'choose' });
          }}
        >
          Cancel
        </button>
      </main>
    );
  }
  if (phase.step === 'failed') {
    return (
      <main className="notice upload">
        <h1>Transpose a sheet</h1>
        <p className="error" role="alert">
          Could not read the sheet: {phase.message}
        </p>
        <button type="button" className="primary" onClick={startOver}>
          Start over
        </button>
      </main>
    );
  }
  return (
    <main
      className="notice upload"
      onDragOver={() => setDragging(true)}
      onDragLeave={() => setDragging(false)}
    >
      <h1>Transpose a sheet</h1>
      {/* shows where to drop; a drop anywhere on the page counts */}
      <div className={dragging ? 'drop dragging' : 'drop'}>
        <p>
          Add a MusicXML, MXL, MIDI or PDF file, or one or more pictures of a sheet, drop it here, and choose the
          key you want.
        </p>
        <label className="button primary">
          Choose a file
          <input
            type="file"
            accept={ACCEPT}
            multiple
            className="visually-hidden"
            onChange={(event) => {
              add(Array.from(event.target.files ?? []));
              event.target.value = '';
            }}
          />
        </label>
        {pictures.length > 0 && (
          <>
            <ol className="pictures" aria-label="Pages">
              {pictures.map((file, index) => (
                <li key={`${index}${file.name}`}>
                  <div className="picture">
                    <span>{file.name}</span>
                    <button
                      type="button"
                      aria-label={`Remove ${file.name}`}
                      onClick={() => setPictures(pictures.filter((_, i) => i !== index))}
                    >
                      Remove
                    </button>
                  </div>
                </li>
              ))}
            </ol>
            <button type="button" className="primary" onClick={() => start(pictures)}>
              Start
            </button>
          </>
        )}
      </div>
    </main>
  );
}
