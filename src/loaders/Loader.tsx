import { useEffect, useRef, useState } from 'react';
import { easeProgress } from './ease.ts';
import type { Scene } from './scenes.ts';
import { keyboard, staffRing } from './scenes.ts';

interface Props {
  /** fraction of the job done, 0..1, as the backend reports it */
  progress: number;
  /** what the job is doing now */
  status: string;
}

const toPercent = (fraction: number) => Math.round(fraction * 100);

/** A scene turning over a large % and a status line. Fills the stage it is put in. */
function Loader({ scene, progress, status }: Props & { scene: Scene }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const target = useRef(progress);
  // set while the scene stands still: draws the one frame a new value needs
  const repaint = useRef<(() => void) | null>(null);
  // what is on screen: it eases toward the reported value, so it never jumps
  const [percent, setPercent] = useState(() => toPercent(progress));

  useEffect(() => {
    target.current = progress;
    repaint.current?.();
  }, [progress]);

  useEffect(() => {
    const canvas = canvasRef.current!;
    const ctx = canvas.getContext('2d')!;
    const css = getComputedStyle(canvas);
    const gold = css.getPropertyValue('--gold').trim();
    const ivory = css.getPropertyValue('--ivory').trim();
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
    let width = 0;
    let height = 0;
    let shown = target.current;
    let time = 0;

    const paint = () => {
      setPercent(toPercent(shown));
      ctx.clearRect(0, 0, width, height);
      scene(ctx, {
        width,
        height,
        time,
        progress: shown,
        scale: Math.min(width / 300, height / 250, 2),
        gold,
        ivory,
      });
    };
    const resize = () => {
      const scale = window.devicePixelRatio;
      width = canvas.clientWidth;
      height = canvas.clientHeight;
      canvas.width = Math.round(width * scale);
      canvas.height = Math.round(height * scale);
      ctx.setTransform(scale, 0, 0, scale, 0, 0);
      ctx.lineWidth = 0.9;
      ctx.lineCap = 'round';
      paint();
    };
    const observer = new ResizeObserver(resize);
    observer.observe(canvas);
    resize();

    let raf = 0;
    if (still) {
      // nothing moves: a frame per size and per reported value, which the % goes straight to
      repaint.current = () => {
        shown = Math.max(shown, target.current);
        paint();
      };
    } else {
      let last = performance.now();
      raf = requestAnimationFrame(function draw(now) {
        // a tab that was in the background comes back with one long frame
        const dt = Math.min(0.1, (now - last) / 1000);
        last = now;
        // the page's clock, not this loader's: one loader taking over from another carries on its turn
        time = now / 1000;
        shown = easeProgress(shown, target.current, dt);
        paint();
        raf = requestAnimationFrame(draw);
      });
    }
    return () => {
      cancelAnimationFrame(raf);
      repaint.current = null;
      observer.disconnect();
    };
  }, [scene]);

  return (
    <>
      <div
        className="stage loader"
        role="progressbar"
        aria-label={status}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={toPercent(progress)}
      >
        <canvas ref={canvasRef} aria-hidden="true" />
        <div className="readout">
          <span className="percent">
            {percent}
            <sup>%</sup>
          </span>
          <span className="loader-status">{status}</span>
        </div>
      </div>
      {/* what is inside a progressbar is not read out, so a change of status is announced from beside it */}
      <p className="visually-hidden" role="status">
        {status}
      </p>
    </>
  );
}

/** The loader for making a song. */
export const KeyboardLoader = (props: Props) => <Loader scene={keyboard} {...props} />;

/** The loader for making or reading a sheet. */
export const StaffRingLoader = (props: Props) => <Loader scene={staffRing} {...props} />;

/** The staff ring once the score exists, while its pages are drawn. */
export const DrawingLoader = () => <StaffRingLoader progress={1} status="Drawing the score" />;

/** Covers the pages with the drawing loader until they are drawn for the first time. */
export const DrawingCover = ({ drawn }: { drawn: boolean }) =>
  drawn ? null : (
    <div className="drawing">
      <DrawingLoader />
    </div>
  );
