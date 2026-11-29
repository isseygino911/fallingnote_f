/** One point where the score and the recording are known to line up. */
export type Anchor = [quarter: number, seconds: number];

/** Index of the last of `count` ascending values that is `<= target`, or -1 when there is none. */
function lastAtOrBefore(count: number, valueAt: (index: number) => number, target: number): number {
  let low = 0;
  let high = count;
  while (low < high) {
    const mid = (low + high) >>> 1;
    if (valueAt(mid) <= target) low = mid + 1;
    else high = mid;
  }
  return low - 1;
}

/** Linear interpolation from one anchor column to the other, clamped to the first and last anchor. */
function interpolate(anchors: Anchor[], value: number, from: 0 | 1, to: 0 | 1): number {
  const index = lastAtOrBefore(anchors.length, (i) => anchors[i][from], value);
  if (index < 0) return anchors[0][to];
  if (index === anchors.length - 1) return anchors[index][to];
  const before = anchors[index];
  const after = anchors[index + 1];
  const fraction = (value - before[from]) / (after[from] - before[from]);
  return before[to] + fraction * (after[to] - before[to]);
}

export const secondsToQuarter = (anchors: Anchor[], seconds: number) =>
  interpolate(anchors, seconds, 1, 0);

export const quarterToSeconds = (anchors: Anchor[], quarter: number) =>
  interpolate(anchors, quarter, 0, 1);

/** Index of the last qstamp `<= quarter`, or -1 before the first. */
export const entryIndexAt = (qstamps: number[], quarter: number) =>
  lastAtOrBefore(qstamps.length, (i) => qstamps[i], quarter);

/** A click on an entry: its index, and the time the clock was sent to. */
export interface Hold {
  index: number;
  seconds: number;
}

/** How far, in seconds, the clock may be from where a click sent it and still count as being there. */
const HOLD_SECONDS = 0.05;

/**
 * True while the clock is where the click sent it. Until it moves on, the clicked entry is the one
 * to show: seconds turned back into quarters can fall a hair short of the entry, and every entry
 * after the last anchor shares that anchor's time.
 */
export const holds = (hold: Hold, seconds: number) => Math.abs(seconds - hold.seconds) <= HOLD_SECONDS;
