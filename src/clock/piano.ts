import * as Tone from 'tone';

/** Salamander Grand Piano (CC-BY 3.0): every third semitone from A0 to C8. */
const SAMPLE_BASE_URL = 'https://tonejs.github.io/audio/salamander/';
const SAMPLE_URLS: Record<string, string> = { A0: 'A0.mp3', C8: 'C8.mp3' };
for (let octave = 1; octave <= 7; octave++) {
  SAMPLE_URLS[`C${octave}`] = `C${octave}.mp3`;
  SAMPLE_URLS[`D#${octave}`] = `Ds${octave}.mp3`;
  SAMPLE_URLS[`F#${octave}`] = `Fs${octave}.mp3`;
  SAMPLE_URLS[`A${octave}`] = `A${octave}.mp3`;
}

/** Seconds a string takes to fade once its damper falls. */
const RELEASE = 0.8;
/** A room around the piano: a short tail, mixed low. */
const REVERB = { decay: 2.4, wet: 0.2 };

export type SampleState = 'loading' | 'ready' | 'error';

export interface Piano {
  sampler: Tone.Sampler;
  dispose(): void;
}

/**
 * The sampled piano in its room. Loads at once and calls `onSettled` when the
 * samples and the reverb are ready, or when either fails. The audio context
 * still needs Tone.start() from a user gesture before anything is heard.
 */
export function createPiano(onSettled: (state: Exclude<SampleState, 'loading'>) => void): Piano {
  const reverb = new Tone.Reverb(REVERB).toDestination();
  const failed = () => onSettled('error');
  const sampler = new Tone.Sampler({
    urls: SAMPLE_URLS,
    baseUrl: SAMPLE_BASE_URL,
    release: RELEASE,
    // the reverb is silent until its impulse response has been generated
    onload: () => void reverb.ready.then(() => onSettled('ready'), failed),
    onerror: failed,
  }).connect(reverb);
  return {
    sampler,
    dispose() {
      sampler.dispose();
      reverb.dispose();
    },
  };
}
