import type { SampleState } from './instruments.ts';
import { Instruments } from './instruments.ts';

export type { SampleState };

export interface Piano {
  /**
   * Plays MIDI `pitch` at `velocity` (0–1) from audio-context `time` for `length`
   * seconds, then fades over `fade` seconds (the piano's own release when not given).
   */
  play(pitch: number, velocity: number, length: number, time: number, fade?: number): void;
  /** A key held down live, sounding until `lift`. */
  press(pitch: number, velocity: number): void;
  lift(pitch: number): void;
  /** Silences everything sounding or scheduled. */
  stopAll(): void;
  dispose(): void;
}

/**
 * The Splendid Grand Piano, in a room. Loads at once and calls `onSettled`
 * when the samples and the reverb are ready, or when either fails.
 */
export function createPiano(onSettled: (state: Exclude<SampleState, 'loading'>) => void): Piano {
  const instruments = new Instruments();
  instruments.ready([{ sound: 'piano' }]).then(
    () => onSettled('ready'),
    () => onSettled('error'),
  );
  return {
    play: (...note) => instruments.play('piano', ...note),
    press: (pitch, velocity) => instruments.press('piano', pitch, velocity),
    lift: (pitch) => instruments.lift(pitch),
    stopAll: () => instruments.stopAll(),
    dispose: () => instruments.dispose(),
  };
}
