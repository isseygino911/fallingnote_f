import type { SmplrOptions } from 'smplr';
import { Mellotron, Scheduler, Smolken, Soundfont, SplendidGrandPiano } from 'smplr';
import * as Tone from 'tone';
import type { Sound } from './sounds.ts';
import type { Sampled } from './steinway.ts';
import { Steinway } from './steinway.ts';

/** Seconds a piano string takes to fade once its damper falls. */
const RELEASE = 0.8;
/** A room around the instruments: a short tail, mixed low. */
const ROOM = { decay: 2.4, wet: 0.2 };

export type SampleState = 'loading' | 'ready' | 'error';

type Options = Partial<SmplrOptions> & { destination: AudioNode };

/** Each sound's samples, from smplr: the pianos recorded at several strengths per key, the strings as named. */
const LOADERS: Record<Sound, (context: BaseAudioContext, options: Options) => Sampled> = {
  piano: (context, options) => SplendidGrandPiano(context, { decayTime: RELEASE, ...options }),
  steinway: Steinway,
  violin: (context, options) => Soundfont(context, { instrument: 'violin', ...options }),
  strings: (context, options) => Soundfont(context, { instrument: 'string_ensemble_1', ...options }),
  mellotron: (context, options) => Mellotron(context, { instrument: 'TRON 16VLNS', ...options }),
  bass: (context, options) => Smolken(context, { instrument: 'Arco', ...options }),
};

/**
 * How much each sound is turned up or down so they play equally loud: their
 * samples come recorded at very different levels. Measured as the loudest
 * 0.4 s of the same five notes at the same velocity, brought to about the Mellotron's.
 */
const LEVELS: Record<Sound, number> = { piano: 0.8, steinway: 1.9, violin: 4.5, strings: 1.2, mellotron: 1, bass: 1.25 };

/**
 * smplr's options for Tone's context now. smplr holds back a note more than a
 * moment ahead and sends it on a timer, which a render outruns, so rendering
 * offline every note is placed at once.
 */
export function smplrOptions(): Partial<SmplrOptions> {
  const context = Tone.getContext();
  if (!(context instanceof Tone.OfflineContext)) return {};
  return { scheduler: Scheduler(context.rawContext as BaseAudioContext, { lookaheadMs: Infinity }) };
}

/** Each live key's own voice, so letting it go leaves a loop's note of that pitch sounding. */
const liveId = (pitch: number) => `live-${pitch}`;

const midiVelocity = (velocity: number) => Math.round(velocity * 127);

/**
 * The sounds, in one room, each loaded the first time it is wanted. They play
 * on Tone's audio context at the time they are made (an offline one while
 * rendering), so a time from Tone's clock is a time for them; a live context
 * still needs Tone.start() from a user gesture before anything is heard.
 */
export class Instruments {
  private readonly loaded = new Map<Sound, { smplr: Sampled; state: SampleState; ready: Promise<void> }>();
  /** the sound each key held live plays, to let go of the same one */
  private readonly held = new Map<number, Sound>();
  private readonly context = Tone.getContext().rawContext as BaseAudioContext;
  // Tone's reverb: smplr's own will not take Tone's wrapped audio context
  private readonly reverb = new Tone.Reverb(ROOM).toDestination();
  private readonly input = this.context.createGain();
  private readonly options = smplrOptions();

  /** `onState` hears when a sound loads or fails. */
  constructor(private readonly onState: () => void = () => {}) {
    Tone.connect(this.input, this.reverb);
  }

  /** Starts loading `sound`; loading, ready, or error. */
  state(sound: Sound): SampleState {
    return this.instrument(sound).state;
  }

  /** Resolves once every one of `sounds` can be heard; rejects when one fails. */
  async ready(sounds: Iterable<Sound>) {
    await Promise.all([...new Set(sounds)].map((sound) => this.instrument(sound).ready));
  }

  /**
   * Plays MIDI `pitch` as `sound` at `velocity` (0–1) from audio-context `time` for
   * `length` seconds, then fades over `fade` seconds (the sound's own release when not given).
   */
  play(sound: Sound, pitch: number, velocity: number, length: number, time: number, fade?: number) {
    const entry = this.instrument(sound);
    if (entry.state !== 'ready' || velocity <= 0) return;
    entry.smplr.start({
      note: pitch,
      velocity: midiVelocity(velocity),
      time,
      duration: length,
      // a note that fades as the pedal lifts was struck with it down
      ...(fade !== undefined && { ampRelease: fade, pedal: true }),
    });
  }

  /** A key held down live, sounding as `sound` until `lift`; `pedal` when the sustain pedal is down. */
  press(sound: Sound, pitch: number, velocity: number, pedal = false) {
    const entry = this.instrument(sound);
    if (entry.state !== 'ready') return;
    this.held.set(pitch, sound);
    entry.smplr.start({ note: pitch, velocity: midiVelocity(velocity), stopId: liveId(pitch), pedal });
  }

  lift(pitch: number) {
    const sound = this.held.get(pitch);
    if (sound === undefined) return;
    this.held.delete(pitch);
    this.loaded.get(sound)?.smplr.stop({ stopId: liveId(pitch) });
  }

  /** Silences everything sounding or scheduled. */
  stopAll() {
    for (const { smplr } of this.loaded.values()) smplr.stop();
  }

  dispose() {
    for (const { smplr } of this.loaded.values()) smplr.dispose();
    this.loaded.clear();
    this.reverb.dispose();
  }

  private instrument(sound: Sound) {
    const loaded = this.loaded.get(sound);
    if (loaded) return loaded;
    const level = this.context.createGain();
    level.gain.value = LEVELS[sound];
    level.connect(this.input);
    const smplr = LOADERS[sound](this.context, { ...this.options, destination: level });
    // the reverb is silent until its impulse response has been generated
    const ready = Promise.all([smplr.ready, this.reverb.ready]).then(() => {});
    const entry = { smplr, state: 'loading' as SampleState, ready };
    this.loaded.set(sound, entry);
    ready
      .then(
        () => (entry.state = 'ready'),
        () => (entry.state = 'error'),
      )
      .finally(this.onState);
    return entry;
  }
}
