import { SplendidGrandPiano } from 'smplr';
import * as Tone from 'tone';

/** Seconds a string takes to fade once its damper falls. */
const RELEASE = 0.8;
/** A room around the piano: a short tail, mixed low. */
const ROOM = { decay: 2.4, wet: 0.2 };

export type SampleState = 'loading' | 'ready' | 'error';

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

/** Each live key's own voice, so letting it go leaves a loop's note of that pitch sounding. */
const liveId = (pitch: number) => `live-${pitch}`;

/**
 * The Splendid Grand Piano (smplr), recorded at several strengths per key, in
 * a room. Loads at once and calls `onSettled` when the samples and the reverb
 * are ready, or when either fails. It plays on Tone's audio context, so a time
 * from Tone's clock is a time for it; that context still needs Tone.start()
 * from a user gesture before anything is heard.
 */
export function createPiano(onSettled: (state: Exclude<SampleState, 'loading'>) => void): Piano {
  const context = Tone.getContext().rawContext as AudioContext;
  // Tone's reverb: smplr's own will not take Tone's wrapped audio context
  const reverb = new Tone.Reverb(ROOM).toDestination();
  const input = context.createGain();
  Tone.connect(input, reverb);
  const piano = SplendidGrandPiano(context, { decayTime: RELEASE, destination: input });
  let ready = false;
  // the reverb is silent until its impulse response has been generated
  Promise.all([piano.ready, reverb.ready]).then(
    () => {
      ready = true;
      onSettled('ready');
    },
    () => onSettled('error'),
  );
  const midiVelocity = (velocity: number) => Math.round(velocity * 127);
  return {
    play(pitch, velocity, length, time, fade) {
      if (!ready || velocity <= 0) return;
      piano.start({
        note: pitch,
        velocity: midiVelocity(velocity),
        time,
        duration: length,
        ...(fade !== undefined && { ampRelease: fade }),
      });
    },
    press(pitch, velocity) {
      if (ready) piano.start({ note: pitch, velocity: midiVelocity(velocity), stopId: liveId(pitch) });
    },
    lift(pitch) {
      if (ready) piano.stop({ stopId: liveId(pitch) });
    },
    stopAll() {
      piano.stop();
    },
    dispose() {
      piano.stop();
      piano.output.disconnect();
      reverb.dispose();
    },
  };
}
