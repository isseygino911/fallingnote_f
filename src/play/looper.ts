import * as Tone from 'tone';
import type { SavedLoops } from './loopStore.ts';
import type { Baked, LoopNote, Meter, Quantize, Take, TimeSignature } from './loops.ts';
import { bake, gridTicks, meter, nextBar } from './loops.ts';

export const MIN_BPM = 40;
export const MAX_BPM = 240;

export interface Layer {
  id: number;
  name: string;
  bars: number;
  playing: boolean;
  /** holds only drum hits */
  drums: boolean;
  notes: LoopNote[];
  /** silenced without stopping */
  muted: boolean;
  solo: boolean;
  /** the transport tick the loop last started from; null while stopped */
  from: number | null;
}

interface LayerPart extends Layer {
  part: Tone.Part<LoopNote & { time: string }>;
}

/** Counting in also covers waiting for the next bar line while loops play. */
export type Recording = 'off' | 'count-in' | 'recording';

export interface Beat {
  /** from 1 */
  bar: number;
  /** from 1 */
  beat: number;
  countIn: boolean;
}

/** Sounds and shows one loop note `seconds` long at audio-context `time`. */
export type PlayNote = (note: LoopNote, seconds: number, time: number) => void;

/**
 * Loop layers on Tone's transport: a tempo grid with a metronome, recording
 * live playing into a new layer of whole bars, and each layer looping in step
 * with the others. Read its fields to draw it; `onChange` fires after every change.
 */
export class Looper {
  bpm = 90;
  signature: TimeSignature = '4/4';
  quantize: Quantize = '1/8';
  metronome = true;
  countIn = true;
  recording: Recording = 'off';
  layers: LayerPart[] = [];
  /** the beat last heard; null while stopped */
  beat: Beat | null = null;
  /** the metronome runs for the sheet alone, not for loops or a recording */
  private clicking = false;

  private readonly transport = Tone.getTransport();
  private readonly click = new Tone.Synth().toDestination();
  private clickId: number | undefined;
  /** tick of the bar line recording starts on */
  private recordFrom = 0;
  private recordStartId: number | undefined;
  private takes: Take[] = [];
  private lastId = 0;

  constructor(
    private readonly playNote: PlayNote,
    private readonly onChange: () => void,
  ) {
    this.click.oscillator.type = 'square';
    this.click.envelope.attack = 0.001;
    this.click.envelope.decay = 0.04;
    this.click.envelope.sustain = 0;
    this.click.envelope.release = 0.01;
    this.click.volume.value = -14;
    this.transport.bpm.value = this.bpm;
    this.applySignature();
  }

  private get meter(): Meter {
    return meter(this.signature, this.transport.PPQ);
  }

  get barTicks() {
    return this.meter.barTicks;
  }

  private get running() {
    return this.transport.state === 'started';
  }

  /** The transport tick being heard now. */
  private nowTick() {
    return this.transport.getTicksAtTime(Tone.immediate());
  }

  private seconds(ticks: number) {
    return (ticks * 60) / (this.transport.bpm.value * this.transport.PPQ);
  }

  private applySignature() {
    const [beats, unit] = this.signature.split('/').map(Number);
    this.transport.timeSignature = [beats, unit];
    if (this.clickId !== undefined) this.transport.clear(this.clickId);
    this.clickId = this.transport.scheduleRepeat(this.onBeat, `${this.meter.beatTicks}i`, 0);
  }

  private onBeat = (time: number) => {
    const { beats, beatTicks, accents } = this.meter;
    const count = Math.round(this.transport.getTicksAtTime(time) / beatTicks);
    const beat = count % beats;
    const countIn = this.recording === 'count-in' && count * beatTicks < this.recordFrom;
    if (this.metronome || countIn) {
      const pitch = beat === 0 ? 'C6' : accents.includes(beat) ? 'G5' : 'C5';
      this.click.triggerAttackRelease(pitch, 0.03, time);
    }
    Tone.getDraw().schedule(() => {
      // a beat queued just before Stop all arrives after it
      if (!this.running) return;
      this.beat = { bar: Math.floor(count / beats) + 1, beat: beat + 1, countIn };
      this.onChange();
    }, time);
  };

  /** The transport tick being heard now; null while stopped. */
  heardTick() {
    return this.running ? this.nowTick() : null;
  }

  /** Seconds since the bar line being heard; 0 while stopped. */
  secondsIntoBar() {
    return this.running ? this.seconds(this.nowTick() % this.meter.barTicks) : 0;
  }

  setBpm(bpm: number) {
    this.bpm = Math.min(MAX_BPM, Math.max(MIN_BPM, Math.round(bpm)));
    this.transport.bpm.value = this.bpm;
    this.onChange();
  }

  /** Locked while there is a layer or a recording: they are in the old meter. */
  get signatureLocked() {
    return this.layers.length > 0 || this.recording !== 'off';
  }

  setSignature(signature: TimeSignature) {
    if (this.signatureLocked) return;
    this.signature = signature;
    this.applySignature();
    this.onChange();
  }

  setQuantize(quantize: Quantize) {
    this.quantize = quantize;
    this.onChange();
  }

  setMetronome(on: boolean) {
    this.metronome = on;
    this.onChange();
  }

  setCountIn(on: boolean) {
    this.countIn = on;
    this.onChange();
  }

  /**
   * Starts the metronome from bar 1 at once, for playing along to while writing the sheet.
   * Does nothing while loops or a recording keep time already.
   */
  startClick() {
    if (this.running) return;
    void Tone.start();
    this.transport.position = 0;
    this.transport.start(Tone.immediate());
    this.clicking = true;
    this.onChange();
  }

  /** Stops the metronome `startClick` started, if nothing else has begun to use the beat since. */
  stopClick() {
    if (!this.clicking) return;
    this.clicking = false;
    if (this.recording !== 'off' || this.layers.some((layer) => layer.playing)) return;
    this.transport.stop();
    this.beat = null;
    this.onChange();
  }

  /** Starts the transport from bar 1. */
  private startTransport() {
    void Tone.start();
    this.transport.position = 0;
    this.transport.start();
  }

  /**
   * Records from the next bar line while loops play; otherwise from bar 1,
   * after a bar of count-in when that is on.
   */
  record() {
    if (this.recording !== 'off') return;
    const { barTicks } = this.meter;
    this.takes = [];
    if (this.running) {
      this.recordFrom = nextBar(this.transport.ticks, barTicks);
    } else {
      this.startTransport();
      this.recordFrom = this.countIn ? barTicks : 0;
    }
    if (this.recordFrom === 0) {
      this.recording = 'recording';
    } else {
      this.recording = 'count-in';
      this.recordStartId = this.transport.scheduleOnce((time) => {
        Tone.getDraw().schedule(() => {
          this.recording = 'recording';
          this.onChange();
        }, time);
      }, `${this.recordFrom}i`);
    }
    this.onChange();
  }

  /** A note started sounding; `pitch` as heard. */
  noteOn(pitch: number, velocity: number) {
    if (this.recording === 'off') return;
    this.takes.push({ pitch, drum: false, velocity, start: this.nowTick(), end: null });
  }

  /** A drum pad (from 0) was hit. */
  hit(pad: number, velocity: number) {
    if (this.recording === 'off') return;
    const start = this.nowTick();
    this.takes.push({ pitch: pad, drum: true, velocity, start, end: start });
  }

  /** A note stopped sounding: its key came up, or the pedal let it go. */
  noteOff(pitch: number) {
    if (this.recording === 'off') return;
    const take = this.takes.find((t) => !t.drum && t.pitch === pitch && t.end === null);
    if (take) take.end = this.nowTick();
  }

  /**
   * Ends the recording. What was played becomes a layer of whole bars that
   * starts looping at the bar line after now; during the count-in it is a cancel.
   */
  done() {
    if (this.recording === 'off') return;
    const to = this.nowTick();
    const { barTicks } = this.meter;
    const baked =
      to > this.recordFrom
        ? bake(this.takes, this.recordFrom, to, barTicks, gridTicks(this.quantize, this.transport.PPQ), this.transport.PPQ)
        : null;
    this.endRecording();
    if (baked) {
      const layer = this.addLayer(baked);
      this.startLayer(layer, this.recordFrom + baked.bars * barTicks);
    }
    this.onChange();
  }

  private endRecording() {
    this.recording = 'off';
    this.takes = [];
    if (this.recordStartId !== undefined) this.transport.clear(this.recordStartId);
    this.recordStartId = undefined;
  }

  /** A new layer, stopped. */
  private addLayer({ bars, notes }: Baked, saved?: Pick<Layer, 'name' | 'muted' | 'solo'>): LayerPart {
    const id = ++this.lastId;
    const drums = notes.every((note) => note.drum);
    const layer: LayerPart = {
      id,
      name: `${drums ? 'Drums' : 'Loop'} ${id}`,
      muted: false,
      solo: false,
      ...saved,
      bars,
      playing: false,
      drums,
      notes,
      from: null,
      part: new Tone.Part<LoopNote & { time: string }>(
        (time, note) => this.audible(layer) && this.playNote(note, this.seconds(note.duration), time),
        notes.map((note) => ({ ...note, time: `${note.tick}i` })),
      ),
    };
    layer.part.loop = true;
    layer.part.loopEnd = `${bars * this.meter.barTicks}i`;
    this.layers.push(layer);
    return layer;
  }

  private startLayer(layer: LayerPart, tick: number) {
    layer.part.start(`${tick}i`);
    layer.playing = true;
    layer.from = tick;
  }

  /** Heard: not muted, and soloed when any layer is. */
  audible(layer: Layer) {
    return !layer.muted && (layer.solo || !this.layers.some((l) => l.solo));
  }

  toggleMute(id: number) {
    this.change(id, (layer) => (layer.muted = !layer.muted));
  }

  toggleSolo(id: number) {
    this.change(id, (layer) => (layer.solo = !layer.solo));
  }

  private change(id: number, apply: (layer: LayerPart) => void) {
    const layer = this.layers.find((l) => l.id === id);
    if (!layer) return;
    apply(layer);
    this.onChange();
  }

  /** What to keep across reloads. */
  snapshot(): SavedLoops {
    return {
      bpm: this.bpm,
      signature: this.signature,
      quantize: this.quantize,
      layers: this.layers.map(({ name, bars, notes, muted, solo }) => ({ name, bars, notes, muted, solo })),
    };
  }

  /** Puts back what `snapshot` kept, every layer stopped. */
  restore({ bpm, signature, quantize, layers }: SavedLoops) {
    for (const layer of this.layers) layer.part.dispose();
    this.layers = [];
    this.bpm = bpm;
    this.transport.bpm.value = bpm;
    this.signature = signature;
    this.applySignature();
    this.quantize = quantize;
    for (const { name, bars, notes, muted, solo } of layers) this.addLayer({ bars, notes }, { name, muted, solo });
    this.onChange();
  }

  /** Every layer from bar 1. */
  playAll() {
    if (!this.layers.length) return;
    this.transport.stop();
    for (const layer of this.layers) {
      layer.part.stop(0);
      this.startLayer(layer, 0);
    }
    this.startTransport();
    this.onChange();
  }

  /** Stops every layer, the metronome and any recording. */
  stopAll() {
    this.endRecording();
    this.transport.stop();
    for (const layer of this.layers) {
      layer.part.stop(0);
      layer.playing = false;
      layer.from = null;
    }
    this.beat = null;
    this.onChange();
  }

  /** Stops a layer at once, or starts it at the next bar line (bar 1 when nothing runs). */
  toggleLayer(id: number) {
    const layer = this.layers.find((l) => l.id === id);
    if (!layer) return;
    if (layer.playing) {
      layer.part.stop();
      layer.playing = false;
      layer.from = null;
    } else if (this.running) {
      this.startLayer(layer, nextBar(this.transport.ticks, this.meter.barTicks));
    } else {
      layer.part.stop(0);
      this.startLayer(layer, 0);
      this.startTransport();
    }
    this.onChange();
  }

  renameLayer(id: number, name: string) {
    const layer = this.layers.find((l) => l.id === id);
    const trimmed = name.trim();
    if (!layer || !trimmed) return;
    layer.name = trimmed;
    this.onChange();
  }

  deleteLayer(id: number) {
    const layer = this.layers.find((l) => l.id === id);
    if (!layer) return;
    layer.part.dispose();
    this.layers = this.layers.filter((l) => l !== layer);
    this.onChange();
  }

  dispose() {
    this.endRecording();
    this.transport.stop();
    this.transport.cancel(0);
    for (const layer of this.layers) layer.part.dispose();
    this.click.dispose();
  }
}
