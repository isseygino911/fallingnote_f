import { useEffect, useMemo, useRef } from 'react';
import { assignHands } from '../shared/hands.ts';
import type { Note } from '../shared/types.ts';
import type { Clock } from '../clock/clock.ts';
import type { KeyRect } from './keyboard.ts';
import { keyLayout } from './keyboard.ts';
import { drawFrame } from './render.ts';
import { Sparks } from './sparks.ts';
import { longestNote } from './visible.ts';

interface Props {
  notes: Note[];
  clock: Clock;
  /** transposition in semitones */
  offset: number;
  /** write each falling note's name on it */
  showNames: boolean;
}

export function NoteCanvas({ notes, clock, offset, showNames }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const hands = useMemo(() => assignHands(notes), [notes]);

  useEffect(() => {
    const canvas = canvasRef.current!;
    const ctx = canvas.getContext('2d')!;
    const maxDuration = longestNote(notes);
    let width = 0;
    let height = 0;
    let keys: KeyRect[] = [];
    const sparks = matchMedia('(prefers-reduced-motion: reduce)').matches ? undefined : new Sparks();
    let last = clock.now();

    const resize = () => {
      const scale = window.devicePixelRatio;
      width = canvas.clientWidth;
      height = canvas.clientHeight;
      canvas.width = Math.round(width * scale);
      canvas.height = Math.round(height * scale);
      ctx.setTransform(scale, 0, 0, scale, 0, 0);
      keys = keyLayout(width);
    };
    const observer = new ResizeObserver(resize);
    observer.observe(canvas);
    resize();

    let raf = requestAnimationFrame(function draw() {
      const now = clock.now();
      // paused or seeking back gives 0; a long jump forward is capped so it is not one burst
      const dt = Math.min(0.05, Math.max(0, now - last));
      last = now;
      drawFrame(ctx, { width, height, keys, notes, hands, maxDuration, now, offset, showNames, sparks, dt });
      raf = requestAnimationFrame(draw);
    });
    return () => {
      cancelAnimationFrame(raf);
      observer.disconnect();
    };
  }, [notes, hands, clock, offset, showNames]);

  return (
    <main className="stage">
      <canvas ref={canvasRef} role="img" aria-label="Falling notes over a piano keyboard" />
    </main>
  );
}
