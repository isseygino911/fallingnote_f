import { useEffect, useMemo, useRef } from 'react';
import { assignHands } from '../shared/hands.ts';
import type { Note } from '../shared/types.ts';
import type { Clock } from '../clock/clock.ts';
import { animateKeyboard } from './animate.ts';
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
    const maxDuration = longestNote(notes);
    const sparks = matchMedia('(prefers-reduced-motion: reduce)').matches ? undefined : new Sparks();
    let last = clock.now();

    return animateKeyboard(canvasRef.current!, (ctx, { width, height, keys }) => {
      const now = clock.now();
      // paused or seeking back gives 0; a long jump forward is capped so it is not one burst
      const dt = Math.min(0.05, Math.max(0, now - last));
      last = now;
      drawFrame(ctx, { width, height, keys, notes, hands, maxDuration, now, offset, showNames, sparks, dt });
    });
  }, [notes, hands, clock, offset, showNames]);

  return (
    <main className="stage">
      <canvas ref={canvasRef} role="img" aria-label="Falling notes over a piano keyboard" />
    </main>
  );
}
