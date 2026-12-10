import * as Tone from 'tone';

/** A room around the instruments: a short tail. */
const ROOM_DECAY = 2.4;

/** The ceiling the master limiter holds the mix under, dB: layered tracks get denser instead of clipping. */
const CEILING_DB = -1;

/** The gain a fader at `level` (0–1) gives: squared, so the lower half of its travel is not all but silent. */
export const faderGain = (level: number) => level * level;

/** Which channel a sound plays on: a track's id, or the keyboard played live. */
export type ChannelId = number | 'live';

interface Channel {
  input: GainNode;
  pan: StereoPannerNode;
  dry: GainNode;
  send: GainNode;
  meter: AnalyserNode;
}

/**
 * The mixing desk the sounds play through: a channel each for the live keyboard
 * and every track, with its level, its place between the speakers, its share
 * of the reverb and a meter, then one room, and a limiter and a meter on
 * everything heard. It is on
 * Tone's audio context at the time it is made (an offline one while rendering).
 */
export class Desk {
  private readonly context = Tone.getContext().rawContext as BaseAudioContext;
  // Tone's reverb: smplr's own will not take Tone's wrapped audio context
  private readonly reverb = new Tone.Reverb({ decay: ROOM_DECAY, wet: 1 }).toDestination();
  private readonly limiter = new Tone.Limiter(CEILING_DB);
  private readonly channels = new Map<ChannelId, Channel>();
  private readonly master = this.context.createAnalyser();
  private readonly samples = new Float32Array(this.master.fftSize);
  /** the reverb is silent until its impulse response has been generated */
  readonly ready: Promise<unknown> = this.reverb.ready;

  constructor() {
    // everything heard, the reverb and the metronome too, goes through the limiter
    Tone.getDestination().chain(this.limiter);
    Tone.connect(Tone.getDestination(), this.master);
  }

  /** Where a sound on channel `id` is sent. */
  input(id: ChannelId): AudioNode {
    return this.channel(id).input;
  }

  /**
   * Places a channel between the left speaker (-1) and the right (1), sends `reverb` (0–1) of it
   * to the room, and sets its fader to `level` (0–1): how loud it is, whatever was played.
   */
  set(id: ChannelId, pan: number, reverb: number, level = 1) {
    const channel = this.channel(id);
    channel.input.gain.value = faderGain(level);
    channel.pan.pan.value = pan;
    channel.dry.gain.value = 1 - reverb;
    channel.send.gain.value = reverb;
  }

  /** The peak of what a channel plays now, 0–1 and over when it clips; `master` for everything heard. */
  level(id: ChannelId | 'master'): number {
    const meter = id === 'master' ? this.master : this.channels.get(id)?.meter;
    if (!meter) return 0;
    meter.getFloatTimeDomainData(this.samples);
    return this.samples.reduce((peak, sample) => Math.max(peak, Math.abs(sample)), 0);
  }

  /** Drops the channels of tracks that are gone; the live one stays. */
  keep(ids: Set<ChannelId>) {
    for (const [id, channel] of this.channels) {
      if (id === 'live' || ids.has(id)) continue;
      for (const node of Object.values(channel)) node.disconnect();
      this.channels.delete(id);
    }
  }

  dispose() {
    this.keep(new Set());
    this.reverb.dispose();
    // the speakers are wired straight again
    Tone.getDestination().chain();
    this.limiter.dispose();
    this.master.disconnect();
  }

  private channel(id: ChannelId): Channel {
    const made = this.channels.get(id);
    if (made) return made;
    const { context } = this;
    const channel: Channel = {
      input: context.createGain(),
      pan: context.createStereoPanner(),
      dry: context.createGain(),
      send: context.createGain(),
      meter: context.createAnalyser(),
    };
    channel.input.connect(channel.pan);
    channel.pan.connect(channel.meter);
    channel.pan.connect(channel.dry);
    channel.pan.connect(channel.send);
    Tone.connect(channel.dry, Tone.getDestination());
    Tone.connect(channel.send, this.reverb);
    this.channels.set(id, channel);
    return channel;
  }
}
