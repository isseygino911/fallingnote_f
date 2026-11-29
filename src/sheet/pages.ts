import type { VerovioToolkit } from 'verovio/esm';

/** Verovio's zoom in percent; 50 draws a staff about as tall as a printed one on an iPad. */
const SCALE = 50;
/** Page height over width: A4. */
const PAGE_RATIO = 297 / 210;
const RESIZE_MS = 200;

/**
 * Draws every page of the loaded score, one above the next, as wide as `host`, and draws them again
 * whenever its width changes. `onLayout` runs after each drawing. Returns the function that stops it.
 *
 * Drawing blocks the page, so the first one waits until a frame has been painted: whatever is shown
 * meanwhile, such as a loader, is on screen while it runs.
 */
export function stackPages(host: HTMLElement, toolkit: VerovioToolkit, onLayout?: () => void): () => void {
  let width = 0;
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
    onLayout?.();
  };

  // the frame after next: the next one is painted in between
  let frame = requestAnimationFrame(() => {
    frame = requestAnimationFrame(layout);
  });
  let timer: number | undefined;
  const observer = new ResizeObserver(() => {
    clearTimeout(timer);
    timer = window.setTimeout(layout, RESIZE_MS);
  });
  observer.observe(host);
  return () => {
    cancelAnimationFrame(frame);
    observer.disconnect();
    clearTimeout(timer);
  };
}
