import type { KeyRect } from './keyboard.ts';
import { keyLayout } from './keyboard.ts';

export interface CanvasSize {
  /** CSS pixels */
  width: number;
  height: number;
  /** keyLayout(width) */
  keys: KeyRect[];
}

/**
 * Calls `draw` every animation frame, with the canvas kept sharp at the
 * screen's pixel ratio and its size and key layout following the element.
 * Returns a function that stops it.
 */
export function animateKeyboard(
  canvas: HTMLCanvasElement,
  draw: (ctx: CanvasRenderingContext2D, size: CanvasSize) => void,
): () => void {
  const ctx = canvas.getContext('2d')!;
  const size: CanvasSize = { width: 0, height: 0, keys: [] };

  const resize = () => {
    const scale = window.devicePixelRatio;
    size.width = canvas.clientWidth;
    size.height = canvas.clientHeight;
    canvas.width = Math.round(size.width * scale);
    canvas.height = Math.round(size.height * scale);
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    size.keys = keyLayout(size.width);
  };
  const observer = new ResizeObserver(resize);
  observer.observe(canvas);
  resize();

  let raf = requestAnimationFrame(function frame() {
    draw(ctx, size);
    raf = requestAnimationFrame(frame);
  });
  return () => {
    cancelAnimationFrame(raf);
    observer.disconnect();
  };
}
