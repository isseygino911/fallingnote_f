import type { SampleLoaderLoadOptions, SmplrOptions } from 'smplr';
import { Mellotron, SampleLoader, Scheduler, Smolken, Soundfont, SplendidGrandPiano } from 'smplr';
import * as Tone from 'tone';
import type { ChannelId } from './desk.ts';
import { Desk } from './desk.ts';
import type { Sound } from './sounds.ts';
import type { Sampled } from './steinway.ts';
import { Steinway } from './steinway.ts';

/** Seconds a piano string takes to fade once its damper falls. */
const RELEASE = 0.8;
/** How much of the live keyboard goes to the reverb: mixed low. */
const LIVE_REVERB = 0.2;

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
  epiano: (context, options) => Soundfont(context, { instrument: 'electric_piano_1', ...options }),
  guitar: (context, options) => Soundfont(context, { instrument: 'acoustic_guitar_steel', ...options }),
  ebass: (context, options) => Soundfont(context, { instrument: 'electric_bass_finger', ...options }),
  pad: (context, options) => Soundfont(context, { instrument: 'pad_2_warm', ...options }),
  lead: (context, options) => Soundfont(context, { instrument: 'lead_2_sawtooth', ...options }),
};

/**
 * How much each sound is turned up or down so they play equally loud: their
 * samples come recorded at very different levels. Measured as the loudest
 * 0.4 s of the same five notes at the same velocity, brought to about the Mellotron's.
 */
const LEVELS: Record<Sound, number> = {
  piano: 0.8,
  steinway: 1.9,
  violin: 4.5,
  strings: 1.2,
  mellotron: 1,
  bass: 1.25,
  epiano: 1.3,
  guitar: 1.5,
  // as full as the double bass, whose low notes measure louder than they sound
  ebass: 1,
  pad: 1.4,
  // a sawtooth sounds louder than it measures
  lead: 1.6,
};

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

/**
 * A loader of samples that every channel of the desk shares. smplr's own shares a sample only
 * once it has loaded, so tracks of one sound starting together would each fetch and decode all
 * of it, more requests at once than a browser takes. Here the loads of one set of samples go one
 * after another: the first fetches them, and the rest find them loaded.
 */
export function sharedLoader(context: BaseAudioContext): SampleLoader {
  const loader = SampleLoader(context);
  const last = new Map<string, Promise<unknown>>();
  const load: SampleLoader['load'] = (json, options) => {
    const from = json.samples.baseUrl;
    const mine = (last.get(from) ?? Promise.resolve()).then(() => loader.load(json, options as SampleLoaderLoadOptions));
    last.set(
      from,
      mine.catch(() => {}),
    );
    return mine;
  };
  return { load };
}

/** Runs `then` once a sound has loaded or failed: smplr throws when one is disposed of mid-load. */
export const whenLoaded = (ready: Promise<unknown>, then: () => void) => void ready.then(then, then);

/** Each live key's own voice, so letting it go leaves a loop's note of that pitch sounding. */
const liveId = (pitch: number) => `live-${pitch}`;

const midiVelocity = (velocity: number) => Math.round(velocity * 127);

/**
 * The sounds, each loaded the first time a channel of the desk wants it; a
 * sound's samples are fetched once and shared by every channel that plays it.
 * They play on Tone's audio context at the time they are made (an offline one
 * while rendering), so a time from Tone's clock is a time for them; a live
 * context still needs Tone.start() from a user gesture before anything is heard.
 */
export class Instruments {
  private readonly loaded = new Map<string, { smplr: Sampled; state: SampleState; ready: Promise<void> }>();
  /** the sound each key held live plays, to let go of the same one */
  private readonly held = new Map<number, Sound>();
  private readonly context = Tone.getContext().rawContext as BaseAudioContext;
  private options: Partial<SmplrOptions> = { ...smplrOptions(), loader: sharedLoader(this.context) };
  readonly desk = new Desk();

  /** `onState` hears when a sound loads or fails. */
  constructor(private readonly onState: () => void = () => {}) {
    this.desk.set('live', 0, LIVE_REVERB);
  }

  /** Starts loading `sound` for a channel; loading, ready, or error. */
  state(sound: Sound, channel: ChannelId = 'live'): SampleState {
    return this.instrument(sound, channel).state;
  }

  /** Resolves once every one of `voices` can be heard; rejects when one fails. */
  async ready(voices: Iterable<{ sound: Sound; channel?: ChannelId }>) {
    await Promise.all([...voices].map(({ sound, channel = 'live' }) => this.instrument(sound, channel).ready));
  }

  /** Drops the sounds and channels of tracks that are gone. */
  keep(channels: Set<ChannelId>) {
    for (const [key, { smplr, ready }] of this.loaded) {
      const channel = key.slice(key.indexOf('/') + 1);
      if (channel === 'live' || channels.has(Number(channel))) continue;
      whenLoaded(ready, () => smplr.dispose());
      this.loaded.delete(key);
    }
    this.desk.keep(channels);
  }

  /**
   * Plays MIDI `pitch` as `sound` at `velocity` (0–1) from audio-context `time` for
   * `length` seconds, then fades over `fade` seconds (the sound's own release when not given),
   * on a track's channel or the live one.
   */
  play(sound: Sound, pitch: number, velocity: number, length: number, time: number, fade?: number, channel: ChannelId = 'live') {
    const entry = this.instrument(sound, channel);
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
    const entry = this.instrument(sound, 'live');
    if (entry.state !== 'ready') return;
    this.held.set(pitch, sound);
    entry.smplr.start({ note: pitch, velocity: midiVelocity(velocity), stopId: liveId(pitch), pedal });
  }

  lift(pitch: number) {
    const sound = this.held.get(pitch);
    if (sound === undefined) return;
    this.held.delete(pitch);
    this.loaded.get(`${sound}/live`)?.smplr.stop({ stopId: liveId(pitch) });
  }

  /** Silences everything sounding or scheduled. */
  stopAll() {
    for (const { smplr } of this.loaded.values()) smplr.stop();
  }

  dispose() {
    for (const { smplr, ready } of this.loaded.values()) whenLoaded(ready, () => smplr.dispose());
    this.loaded.clear();
    // the loader holds every decoded sample, gigabytes for a grand piano: whatever still holds this must not hold them
    this.options = {};
    this.desk.dispose();
  }

  private instrument(sound: Sound, channel: ChannelId) {
    const key = `${sound}/${channel}`;
    const loaded = this.loaded.get(key);
    if (loaded) return loaded;
    const level = this.context.createGain();
    level.gain.value = LEVELS[sound];
    level.connect(this.desk.input(channel));
    const smplr = LOADERS[sound](this.context, { ...this.options, destination: level });
    const ready = Promise.all([smplr.ready, this.desk.ready]).then(() => {});
    const entry = { smplr, state: 'loading' as SampleState, ready };
    this.loaded.set(key, entry);
    ready
      .then(
        () => (entry.state = 'ready'),
        () => (entry.state = 'error'),
      )
      .finally(this.onState);
    return entry;
  }
}
