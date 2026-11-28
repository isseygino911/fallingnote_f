/** Song-time transport. */
export interface Clock {
  /** current position in song seconds */
  now(): number;
  isPlaying(): boolean;
  /** must be called from a user gesture */
  play(): void;
  pause(): void;
  seek(time: number): void;
  setSpeed(speed: number): void;
  dispose(): void;
}

export const SPEEDS = [0.25, 0.5, 0.6, 0.7, 0.8, 0.9, 1, 1.25, 1.5];
