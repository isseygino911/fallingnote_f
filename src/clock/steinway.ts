import type { Smplr, SmplrGroup, SmplrOptions, SmplrPreset } from 'smplr';
import { Instrument } from 'smplr';

/** A note to start: MIDI pitch and velocity (0–127), at audio-context `time` for `duration` seconds; neither for a key held live. */
export interface SampledNote {
  note: number;
  velocity: number;
  time?: number;
  duration?: number;
  ampRelease?: number;
  /** names a held note, to stop it alone */
  stopId?: string;
  /** the sustain pedal is down */
  pedal?: boolean;
}

/** What plays a sound's samples: one of smplr's instruments, or several as one. */
export interface Sampled {
  readonly ready: Promise<void>;
  start(note: SampledNote): unknown;
  /** Stops the note held as `stopId`, or with none everything sounding or scheduled. */
  stop(target?: { stopId: string }): void;
  dispose(): void;
}

/** The samples, served with the app from `public/`: their own host is too slow for some 350 files at once. */
const BASE_URL = '/samples/steinway';

/**
 * The recordings of each string: struck with the dampers down, struck with the
 * sustain pedal holding them up so the other strings ring along, and the damper
 * falling back as the key comes up.
 */
const PARTS = ['NoSus', 'Sus', 'Rel'] as const;
type Part = (typeof PARTS)[number];

/** Seconds into a note after which its damper falls unheard: the string has all but died away. */
const RELEASE_GONE = 6;

const number = (value: string | undefined) => (value === undefined ? undefined : Number(value));

/**
 * The instrument's SFZ as one preset per part. smplr's own reading of it would
 * sound all three at once: it knows neither the pedal nor a release trigger.
 */
function presets(sfz: string): Record<Part, SmplrPreset> {
  const groups: { props: Record<string, string>; regions: Record<string, string>[] }[] = [];
  let scope: Record<string, string> = {};
  for (const line of sfz.split('\n').map((l) => l.trim())) {
    if (line === '<group>') groups.push({ props: (scope = {}), regions: [] });
    else if (line === '<region>') groups[groups.length - 1]?.regions.push((scope = {}));
    else if (line.includes('=') && !line.startsWith('//')) scope[line.slice(0, line.indexOf('='))] = line.slice(line.indexOf('=') + 1);
  }
  const preset = (part: Part): SmplrPreset => ({
    samples: { baseUrl: BASE_URL, formats: ['ogg', 'm4a'] },
    groups: groups
      .filter(({ regions }) => regions[0]?.sample.includes(`/${part}/`))
      .map(
        ({ props, regions }): SmplrGroup => ({
          ampAttack: number(props.ampeg_attack),
          ampRelease: number(props.ampeg_release),
          regions: regions.map((region) => ({
            // as the files are named here: no folder of the instrument's name, and `s` for a sharp
            sample: region.sample.replace(/^[^/]*\/|\.wav$/gi, '').replace('#', 's'),
            keyRange: [Number(region.lokey), Number(region.hikey)],
            pitch: Number(region.pitch_keycenter),
            velRange: [Number(region.lovel), Number(region.hivel)],
            volume: number(region.volume),
          })),
        }),
      ),
  });
  return { NoSus: preset('NoSus'), Sus: preset('Sus'), Rel: preset('Rel') };
}

const FromPreset = Instrument<{ preset: Promise<SmplrPreset> }>((_context, { preset }, smplr) =>
  preset.then((json) => smplr.loadInstrument(json)),
);

/**
 * A Steinway B grand, from the Versilian Community Sample Library (CC0): every
 * string at three strengths. A note struck with the pedal down plays the
 * recording made that way; one let go with it up is followed by its damper falling.
 */
export function Steinway(context: BaseAudioContext, options: Partial<SmplrOptions>): Sampled {
  const all = fetch(`${BASE_URL}/steinway.sfz`)
    .then((response) => (response.ok ? response.text() : Promise.reject(new Error(`No Steinway samples: ${response.status}`))))
    .then(presets);
  const part = (name: Part): Smplr => FromPreset(context, { ...options, preset: all.then((parts) => parts[name]) });
  const dampers = part('NoSus');
  const pedal = part('Sus');
  const release = part('Rel');
  /** the notes held live with the dampers down, and when each began */
  const held = new Map<string, { note: SampledNote; from: number }>();
  /** The damper falling on `note`, `seconds` into it; fainter the longer the string has rung. */
  const letGo = (note: SampledNote, seconds: number, time?: number) => {
    const velocity = Math.round(note.velocity * (1 - seconds / RELEASE_GONE));
    if (velocity > 0) release.start({ note: note.note, velocity, time });
  };
  return {
    ready: Promise.all([dampers.ready, pedal.ready, release.ready]).then(() => {}),
    start(note) {
      if (note.pedal) return pedal.start(note);
      dampers.start(note);
      if (note.duration !== undefined) letGo(note, note.duration, (note.time ?? context.currentTime) + note.duration);
      else if (note.stopId !== undefined) held.set(note.stopId, { note, from: context.currentTime });
    },
    stop(target) {
      dampers.stop(target);
      pedal.stop(target);
      if (!target) {
        release.stop();
        return held.clear();
      }
      const key = held.get(target.stopId);
      if (!key) return;
      held.delete(target.stopId);
      letGo(key.note, context.currentTime - key.from);
    },
    dispose() {
      for (const smplr of [dampers, pedal, release]) smplr.dispose();
    },
  };
}
