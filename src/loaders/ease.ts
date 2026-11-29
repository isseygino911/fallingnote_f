/** fraction of the remaining gap closed per second */
const RATE = 5;
/** the slowest the number moves, in fractions per second, so the last of the gap closes too */
const MIN_SPEED = 0.25;

/**
 * The fraction to show `dtSeconds` after `shown`, on its way to `target`.
 * It never goes back and never passes the target, and reaches it in under a second.
 */
export function easeProgress(shown: number, target: number, dtSeconds: number): number {
  const gap = target - shown;
  if (gap <= 0) return shown;
  return Math.min(target, shown + Math.max(gap * RATE, MIN_SPEED) * dtSeconds);
}
