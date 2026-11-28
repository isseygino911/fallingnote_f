import type { MouseEvent } from 'react';
import { useEffect, useMemo, useRef } from 'react';
import type { VerovioToolkit } from 'verovio/esm';
import type { Clock } from './clock/clock.ts';
import type { Anchor, Hold } from './timemap.ts';
import { entryIndexAt, holds, quarterToSeconds, secondsToQuarter } from './timemap.ts';

/** Verovio's zoom in percent; 50 draws a staff about as tall as a printed one on an iPad. */
const SCALE = 50;
/** Page height over width: A4. */
const PAGE_RATIO = 297 / 210;
const RESIZE_MS = 200;
/** How far down the view the current system is put, as a share of the view's height. */
const SCROLL_LEAD = 0.15;

interface Props {
  /** has the score loaded */
  toolkit: VerovioToolkit;
  anchors: Anchor[];
  clock: Clock;
}

/**
 * The note whose box is around the point, the nearest by its centre if several are. A click in a
 * hollow notehead or on a ledger line lands on the staff, not on any part of the note.
 */
function noteAround(page: Element, x: number, y: number): Element | undefined {
  let nearest: Element | undefined;
  let nearestDistance = Infinity;
  for (const note of page.querySelectorAll('.note')) {
    const box = note.getBoundingClientRect();
    if (x < box.left || x > box.right || y < box.top || y > box.bottom) continue;
    const distance = Math.hypot(x - (box.left + box.right) / 2, y - (box.top + box.bottom) / 2);
    if (distance < nearestDistance) {
      nearest = note;
      nearestDistance = distance;
    }
  }
  return nearest;
}

/** Every page of the score, with the notes sounding now highlighted and kept in view. */
export function Score({ toolkit, anchors, clock }: Props) {
  const scroller = useRef<HTMLDivElement>(null);
  const pages = useRef<HTMLDivElement>(null);
  // the last click on a note, until the clock leaves the time it sought to
  const clicked = useRef<Hold | null>(null);

  const timeline = useMemo(() => {
    const qstamps: number[] = [];
    const noteIds: string[][] = [];
    const entryOfNote = new Map<string, number>();
    for (const { qstamp, on } of toolkit.renderToTimemap()) {
      // an entry that only ends notes would blank the highlight until the next one starts
      if (qstamp === undefined || !on?.length) continue;
      for (const id of on) entryOfNote.set(id, qstamps.length);
      qstamps.push(qstamp);
      noteIds.push(on);
    }
    return { qstamps, noteIds, entryOfNote };
  }, [toolkit]);

  useEffect(() => {
    const view = scroller.current!;
    const host = pages.current!;
    let width = 0;
    // null: nothing is highlighted in the pages as they are now
    let shownIndex: number | null = null;
    let shown: Element[] = [];
    let system: Element | null = null;

    const layout = () => {
      // Safari on iPad changes the height alone whenever its toolbar hides; that needs no new layout
      if (host.clientWidth === width) return;
      width = host.clientWidth;
      // with svgViewBox, a page this wide in Verovio units is exactly `width` CSS pixels wide
      const pageWidth = Math.round((width * 100) / SCALE);
      toolkit.setOptions({
        scale: SCALE,
        pageWidth,
        pageHeight: Math.round(pageWidth * PAGE_RATIO),
        adjustPageHeight: true,
        svgViewBox: true,
        footer: 'none',
      });
      toolkit.redoLayout();
      host.innerHTML = Array.from(
        { length: toolkit.getPageCount() },
        (_, page) => `<div class="page">${toolkit.renderToSVG(page + 1)}</div>`,
      ).join('');
      shownIndex = null;
    };

    layout();
    let timer: number | undefined;
    const observer = new ResizeObserver(() => {
      clearTimeout(timer);
      timer = window.setTimeout(layout, RESIZE_MS);
    });
    observer.observe(host);

    let raf = requestAnimationFrame(function frame() {
      const now = clock.now();
      if (clicked.current && !holds(clicked.current, now)) clicked.current = null;
      const index = clicked.current?.index ?? entryIndexAt(timeline.qstamps, secondsToQuarter(anchors, now));
      if (index !== shownIndex) {
        shownIndex = index;
        for (const note of shown) note.classList.remove('playing');
        shown = (timeline.noteIds[index] ?? []).flatMap((id) => document.getElementById(id) ?? []);
        for (const note of shown) note.classList.add('playing');

        const current = shown[0]?.closest('.system');
        if (current && current !== system) {
          system = current;
          const offset = current.getBoundingClientRect().top - view.getBoundingClientRect().top;
          view.scrollTo({ top: view.scrollTop + offset - view.clientHeight * SCROLL_LEAD });
        }
      }
      raf = requestAnimationFrame(frame);
    });

    return () => {
      cancelAnimationFrame(raf);
      observer.disconnect();
      clearTimeout(timer);
    };
  }, [toolkit, anchors, clock, timeline]);

  const seekToNote = (event: MouseEvent) => {
    const target = event.target as Element;
    const page = target.closest('.page');
    const note = target.closest('.note') ?? (page && noteAround(page, event.clientX, event.clientY));
    const index = note ? timeline.entryOfNote.get(note.id) : undefined;
    if (index === undefined) return;
    const seconds = quarterToSeconds(anchors, timeline.qstamps[index]);
    clicked.current = { index, seconds };
    clock.seek(seconds);
  };

  return (
    <div className="score-scroll" ref={scroller}>
      <div className="pages" ref={pages} onClick={seekToNote} />
    </div>
  );
}
