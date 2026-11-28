export interface Loop {
  a: number;
  b: number;
}

/** Song-time transport. Implemented by the recording and by the sampled piano. */
export interface Clock {
  /** current position in song seconds */
  now(): number;
  isPlaying(): boolean;
  /** must be called from a user gesture */
  play(): void;
  pause(): void;
  seek(time: number): void;
  setSpeed(speed: number): void;
  setLoop(loop: Loop | null): void;
  dispose(): void;
}

export const SPEEDS = [0.25, 0.5, 0.6, 0.7, 0.8, 0.9, 1, 1.25, 1.5];

/** Shortest A–B section worth looping, in seconds. */
const MIN_LOOP = 0.25;

export interface LoopPoints {
  a: number | null;
  b: number | null;
}

/**
 * Places one end of the A–B section. An end that would leave the section
 * inverted or too short discards the other end, so the user can re-place it.
 */
export function setLoopPoint(points: LoopPoints, which: 'a' | 'b', time: number): LoopPoints {
  const next = { ...points, [which]: time };
  if (next.a !== null && next.b !== null && next.b - next.a < MIN_LOOP) {
    return which === 'a' ? { a: time, b: null } : { a: null, b: time };
  }
  return next;
}

export function loopFromPoints(points: LoopPoints): Loop | null {
  return points.a !== null && points.b !== null ? { a: points.a, b: points.b } : null;
}

/** Folds a position that has run past B back into the loop. */
export function wrapLoop(time: number, loop: Loop | null): number {
  if (!loop || time < loop.b) return time;
  return loop.a + ((time - loop.b) % (loop.b - loop.a));
}

/** Position after playing from `anchorPosition` for `elapsed` real seconds. */
export function positionAfter(
  anchorPosition: number,
  elapsed: number,
  speed: number,
  loop: Loop | null,
  duration: number,
): number {
  return Math.min(wrapLoop(anchorPosition + elapsed * speed, loop), duration);
}
