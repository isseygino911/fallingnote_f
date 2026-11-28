import { useEffect, useState } from 'react';
import type { Clock } from './clock/clock.ts';
import { formatTime } from './format.ts';

interface Props {
  clock: Clock;
  duration: number;
}

export function SeekBar({ clock, duration }: Props) {
  const [time, setTime] = useState(0);

  useEffect(() => {
    let raf = requestAnimationFrame(function poll() {
      // 20 updates a second is plenty for a slider and a clock readout
      setTime(Math.round(clock.now() * 20) / 20);
      raf = requestAnimationFrame(poll);
    });
    return () => cancelAnimationFrame(raf);
  }, [clock]);

  return (
    <div className="seek">
      <span className="time">{formatTime(time)}</span>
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
      <span className="time">{formatTime(duration)}</span>
    </div>
  );
}
