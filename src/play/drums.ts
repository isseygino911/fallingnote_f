import { DrumMachine } from 'smplr';
import * as Tone from 'tone';
import type { ChannelId, Desk } from '../clock/desk.ts';
import type { SampleState } from '../clock/instruments.ts';
import { sharedLoader, smplrOptions, whenLoaded } from '../clock/instruments.ts';
import type { Kit, PadSound } from './drumKits.ts';

/**
 * The drum machines, each loaded the first time a pad needs it: one per kit for
 * the pads hit live, straight to the speakers, and one per kit on each drum
 * track's channel of the desk; a kit's samples are fetched once. They play in
 * Tone's audio context, so a time from Tone's clock is a time for them.
 */
export class Drums {
  private readonly machines = new Map<string, { machine: DrumMachine; state: SampleState; ready: Promise<unknown> }>();
  private readonly context = Tone.getContext().rawContext as AudioContext;
  private readonly options = { ...smplrOptions(), loader: sharedLoader(this.context) };

  /** `onState` hears when a kit starts loading, loads, or fails; tracks' hits play through `desk`. */
  constructor(
    private readonly onState: () => void,
    private readonly desk: Desk,
  ) {}

  /** Starts loading every kit `pads` use, live or for a track's channel. */
  load(pads: PadSound[], channel?: ChannelId) {
    for (const { kit } of pads) this.machine(kit, channel);
  }

  /** Loading while any of `pads`' kits loads; error when one failed. */
  state(pads: PadSound[]): SampleState {
    const states = pads.map(({ kit }) => this.machines.get(`${kit}/`)?.state ?? 'loading');
    if (states.includes('error')) return 'error';
    return states.includes('loading') ? 'loading' : 'ready';
  }

  /** Resolves once every kit `pads` use can be heard on `channel`; rejects when one fails. */
  async ready(pads: PadSound[], channel: ChannelId) {
    await Promise.all(pads.map(({ kit }) => this.machine(kit, channel).ready));
  }

  /** Drops the machines of tracks that are gone. */
  keep(channels: Set<ChannelId>) {
    for (const [key, { machine, ready }] of this.machines) {
      const channel = key.slice(key.indexOf('/') + 1);
      if (!channel || channels.has(Number(channel))) continue;
      whenLoaded(ready, () => machine.dispose());
      this.machines.delete(key);
    }
  }

  /** Plays `sound` at `velocity` (0–1) at audio-context `time`, live or on a track's channel; nothing while its kit loads. */
  hit({ kit, sound }: PadSound, velocity: number, time: number, channel?: ChannelId) {
    const entry = this.machine(kit, channel);
    if (entry.state === 'ready') entry.machine.start({ note: sound, velocity: Math.round(velocity * 127), time });
  }

  private machine(kit: Kit, channel?: ChannelId) {
    const key = `${kit}/${channel ?? ''}`;
    const loaded = this.machines.get(key);
    if (loaded) return loaded;
    const machine = DrumMachine(this.context, {
      instrument: kit,
      ...this.options,
      ...(channel !== undefined && { destination: this.desk.input(channel) }),
    });
    const entry = { machine, state: 'loading' as SampleState, ready: machine.load };
    this.machines.set(key, entry);
    machine.load
      .then(
        () => (entry.state = 'ready'),
        () => (entry.state = 'error'),
      )
      .finally(this.onState);
    return entry;
  }

  dispose() {
    for (const { machine, ready } of this.machines.values()) whenLoaded(ready, () => machine.dispose());
    this.machines.clear();
  }
}
