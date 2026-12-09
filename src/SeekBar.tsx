import type { CSSProperties } from 'react';
import { useEffect, useState } from 'react';
import type { Clock, LoopPoints } from './clock/clock.ts';
import { formatTime } from './format.ts';

interface Props {
  clock: Clock;
  duration: number;
  /** the ends of the A–B section to mark on the track, where the page has one */
  points?: LoopPoints;
}

export function SeekBar({ clock, duration, points }: Props) {
  const [time, setTime] = useState(0);

  useEffect(() => {
    let raf = requestAnimationFrame(function poll() {
      // 20 updates a second is plenty for a slider and a clock readout
      setTime(Math.round(clock.now() * 20) / 20);
      raf = requestAnimationFrame(poll);
    });
    return () => cancelAnimationFrame(raf);
  }, [clock]);

  const { a = null, b = null } = points ?? {};
  const percent = (t: number) => `${(t / duration) * 100}%`;

  return (
    <div className="seek">
      <span className="time">{formatTime(time)}</span>
      <div className="seek-track" style={{ '--played': percent(time) } as CSSProperties}>
        {a !== null && b !== null && (
          <span className="loop-region" style={{ left: percent(a), width: percent(b - a) }} />
        )}
        {a !== null && <span className="loop-mark" style={{ left: percent(a) }} />}
        {b !== null && <span className="loop-mark" style={{ left: percent(b) }} />}
        <input
          type="range"
          aria-label="Position"
          aria-valuetext={`${formatTime(time)} of ${formatTime(duration)}`}
          min={0}
          max={duration}
          step={0.05}
          value={time}
          onChange={(e) => clock.seek(Number(e.target.value))}
        />
      </div>
      <span className="time">{formatTime(duration)}</span>
    </div>
  );
}
