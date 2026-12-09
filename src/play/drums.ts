import { DrumMachine } from 'smplr';
import * as Tone from 'tone';
import type { SampleState } from '../clock/instruments.ts';
import { smplrOptions } from '../clock/instruments.ts';
import type { Kit, PadSound } from './drumKits.ts';

/**
 * The drum machines, each loaded the first time a pad needs it. They play in
 * Tone's audio context, so a time from Tone's clock is a time for them.
 */
export class Drums {
  private readonly machines = new Map<Kit, { machine: DrumMachine; state: SampleState; ready: Promise<unknown> }>();
  private readonly options = smplrOptions();

  /** `onState` hears when a kit starts loading, loads, or fails. */
  constructor(private readonly onState: () => void) {}

  /** Starts loading every kit `pads` use. */
  load(pads: PadSound[]) {
    for (const { kit } of pads) this.machine(kit);
  }

  /** Loading while any of `pads`' kits loads; error when one failed. */
  state(pads: PadSound[]): SampleState {
    const states = pads.map(({ kit }) => this.machines.get(kit)?.state ?? 'loading');
    if (states.includes('error')) return 'error';
    return states.includes('loading') ? 'loading' : 'ready';
  }

  /** Resolves once every kit `pads` use can be heard; rejects when one fails. */
  async ready(pads: PadSound[]) {
    await Promise.all(pads.map(({ kit }) => this.machine(kit).ready));
  }

  /** Plays `sound` at `velocity` (0–1) at audio-context `time`; nothing while its kit loads. */
  hit({ kit, sound }: PadSound, velocity: number, time: number) {
    const entry = this.machine(kit);
    if (entry.state === 'ready') entry.machine.start({ note: sound, velocity: Math.round(velocity * 127), time });
  }

  private machine(kit: Kit) {
    const loaded = this.machines.get(kit);
    if (loaded) return loaded;
    const machine = DrumMachine(Tone.getContext().rawContext as AudioContext, { instrument: kit, ...this.options });
    const entry = { machine, state: 'loading' as SampleState, ready: machine.load };
    this.machines.set(kit, entry);
    machine.load
      .then(
        () => (entry.state = 'ready'),
        () => (entry.state = 'error'),
      )
      .finally(this.onState);
    return entry;
  }

  dispose() {
    for (const { machine } of this.machines.values()) machine.dispose();
    this.machines.clear();
  }
}
