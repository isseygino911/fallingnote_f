import { useEffect, useRef, useState } from 'react';
import type { VerovioToolkit } from 'verovio/esm';
import { loadVerovio } from '../sheet/verovio.ts';
import type { LiveScore } from './liveScore.ts';
import { scoreXml } from './liveScore.ts';

/** Verovio's zoom in percent, as on Sheet's pages. */
const SCALE = 50;

interface Props {
  score: LiveScore;
  /** changes whenever a note is added to or ends in `score` */
  version: number;
  /** sixteenths the notes snap to */
  grid: number;
  /** seconds, on the clock the score's notes were timed by */
  now: () => number;
  onClear: () => void;
}

/** The piano part written out as a score while it is played, newest bar kept in view. */
export function SheetPanel({ score, version, grid, now, onClear }: Props) {
  const scroller = useRef<HTMLDivElement>(null);
  const host = useRef<HTMLDivElement>(null);
  const [toolkit, setToolkit] = useState<VerovioToolkit | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [width, setWidth] = useState(0);

  useEffect(() => {
    let cancelled = false;
    let made: VerovioToolkit | undefined;
    loadVerovio()
      .then((create) => {
        if (cancelled) return;
        made = create();
        setToolkit(made);
      })
      .catch((reason: Error) => !cancelled && setError(reason.message));
    return () => {
      cancelled = true;
      made?.destroy();
    };
  }, []);

  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => setWidth(Math.round(entry.contentRect.width)));
    observer.observe(scroller.current!);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!toolkit || !width) return;
    // a burst of notes is drawn once, on the next frame
    const frame = requestAnimationFrame(() => {
      if (!score.time) {
        host.current!.innerHTML = '';
        return;
      }
      toolkit.setOptions({
        scale: SCALE,
        // with svgViewBox, a page this wide in Verovio units is exactly `width` CSS pixels wide
        pageWidth: Math.round((width * 100) / SCALE),
        pageHeight: 60000,
        adjustPageHeight: true,
        svgViewBox: true,
        header: 'none',
        footer: 'none',
      });
      toolkit.loadData(scoreXml(score.notes(now()), score.time, grid));
      host.current!.innerHTML = toolkit.renderToSVG(1);
      scroller.current!.scrollTop = scroller.current!.scrollHeight;
    });
    return () => cancelAnimationFrame(frame);
  }, [toolkit, width, score, version, grid, now]);

  return (
    <section className="sheet" id="sheet-panel" aria-label="Sheet music of what you play">
      <div className="sheet-head">
        <h2>Sheet</h2>
        <p className="sheet-hint">
          {score.time ? `${score.time.signature} at ${score.time.bpm} BPM` : 'Play to write. Notes land on the loop tempo.'}
        </p>
        <button type="button" className="toggle" onClick={onClear} disabled={!score.time}>
          Clear
        </button>
      </div>
      <div className="sheet-scroll" ref={scroller}>
        {error && <p role="alert">Could not load the notation: {error}</p>}
        <div className="sheet-paper" ref={host} hidden={!score.time} />
      </div>
    </section>
  );
}
