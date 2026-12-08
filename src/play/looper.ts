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
  /** the tick, counted from bar 1, the loop last started from; null while stopped */
  from: number | null;
}

/** Counting in also covers waiting for the next bar line while loops play. */
export type Recording = 'off' | 'count-in' | 'recording';

export interface Beat {
  /** from 1 */
  bar: number;
  /** from 1 */
  beat: number;
  countIn: boolean;
  /** beats left to count down before recording, in its last bar; null otherwise */
  left: number | null;
}

/** Sounds and shows one loop note `seconds` long at audio-context `time`. */
export type PlayNote = (note: LoopNote, seconds: number, time: number) => void;

/**
 * Loop layers on Tone's transport: a tempo grid with a metronome, recording
 * live playing into a new layer of whole bars, and each layer looping in step
 * with the others. Read its fields to draw it; `onChange` fires after every change.
 *
 * Bars are counted two ways. A *timeline* bar is one as heard, from bar 1 (0
 * here). A *source* bar is one of the loops' endless repeats; cutting a bar from
 * the timeline drops one source bar, so later ones come a bar sooner.
 */
export class Looper {
  bpm = 90;
  signature: TimeSignature = '4/4';
  quantize: Quantize = '1/8';
  metronome = true;
  countIn = true;
  recording: Recording = 'off';
  layers: Layer[] = [];
  /** source bars cut from the timeline, ascending */
  cuts: number[] = [];
  /** the beat last heard; null while stopped */
  beat: Beat | null = null;
  /** the metronome runs for the sheet alone, not for loops or a recording */
  private clicking = false;

  private readonly transport = Tone.getTransport();
  private readonly click = new Tone.Synth().toDestination();
  private clickId: number | undefined;
  /** tick of the bar line recording starts on */
  private recordFrom = 0;
  /**
   * The transport tick counted as bar 1: 0, or where the first loop began, so
   * the count-in and the bars it was recorded in are not left as empty bars.
   */
  private origin = 0;
  private recordStartId: number | undefined;
  private stepId: number | undefined;
  /** the cuts before each delete, for Revert */
  private cutHistory: number[][] = [];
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

  /** Ticks notes snap to; 0 when quantize is off. */
  get grid() {
    return gridTicks(this.quantize, this.transport.PPQ);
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
    if (this.stepId !== undefined) this.transport.clear(this.stepId);
    this.clickId = this.transport.scheduleRepeat(this.onBeat, `${this.meter.beatTicks}i`, 0);
    this.stepId = this.transport.scheduleRepeat(this.onStep, `${this.step}i`, 0);
  }

  /**
   * Plays the notes due in the next 32nd from `time` on. Looking only that far
   * ahead, an edit, a mute or a stop is heard almost at once.
   */
  private onStep = (time: number) => {
    const { barTicks } = this.meter;
    const step = this.step;
    const heard = Math.round(this.transport.getTicksAtTime(time)) - this.origin;
    if (heard < 0) return;
    const source = this.sourceBar(Math.floor(heard / barTicks));
    const into = heard % barTicks;
    for (const layer of this.layers) {
      const loopBar = this.loopBar(layer, source);
      if (!layer.playing || layer.from === null || loopBar === null || !this.audible(layer)) continue;
      const at = loopBar * barTicks + into;
      for (const note of layer.notes) {
        if (note.tick >= at && note.tick < at + step) {
          this.playNote(note, this.seconds(note.duration), time + this.seconds(note.tick - at));
        }
      }
    }
  };

  /** A 32nd, in ticks: how far ahead loop notes are scheduled. */
  private get step() {
    return this.transport.PPQ / 8;
  }

  /** The source bar heard as timeline bar `bar` (from 0). */
  sourceBar(bar: number) {
    let source = bar;
    for (const cut of this.cuts) if (cut <= source) source++;
    return source;
  }

  /** Which of the layer's bars (from 0) plays in source bar `source`; null before it starts. A stopped layer counts from bar 1. */
  loopBar(layer: Layer, source: number) {
    const first = (layer.from ?? 0) / this.meter.barTicks;
    return source < first ? null : (source - first) % layer.bars;
  }

  /** Cuts timeline bars (from 0) out, as one step Revert undoes. */
  deleteBars(bars: number[]) {
    if (!bars.length) return;
    this.cutHistory.push(this.cuts);
    this.cuts = [...new Set([...this.cuts, ...bars.map((bar) => this.sourceBar(bar))])].sort((a, b) => a - b);
    this.onChange();
  }

  get canRevert() {
    return this.cutHistory.length > 0;
  }

  /** Puts back the bars the last delete cut. */
  revert() {
    const cuts = this.cutHistory.pop();
    if (!cuts) return;
    this.cuts = cuts;
    this.onChange();
  }

  private onBeat = (time: number) => {
    const { beats, beatTicks, accents } = this.meter;
    const count = Math.round(this.transport.getTicksAtTime(time) / beatTicks);
    const beat = count % beats;
    const ahead = this.recordFrom - count * beatTicks;
    const countIn = this.recording === 'count-in' && ahead > 0;
    const left = countIn && ahead <= this.meter.barTicks ? Math.round(ahead / beatTicks) : null;
    const heard = count * beatTicks - this.origin;
    if (this.metronome || countIn) {
      const pitch = beat === 0 ? 'C6' : accents.includes(beat) ? 'G5' : 'C5';
      this.click.triggerAttackRelease(pitch, 0.03, time);
    }
    Tone.getDraw().schedule(() => {
      // a beat queued just before Stop all arrives after it
      if (!this.running) return;
      // before bar 1 is the wait for a first loop to start, shown as counting in
      this.beat = { bar: Math.floor(heard / this.meter.barTicks) + 1, beat: beat + 1, countIn: countIn || heard < 0, left };
      this.onChange();
    }, time);
  };

  /** The transport tick being heard now; null while stopped. */
  heardTick() {
    return this.running ? this.nowTick() - this.origin : null;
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
    this.startTransport(Tone.immediate());
    this.clicking = true;
    this.onChange();
  }

  /** Stops the metronome `startClick` started, if nothing else has begun to use the beat since. */
  stopClick() {
    if (!this.clicking) return;
    this.clicking = false;
    if (this.recording !== 'off' || this.layers.some((layer) => layer.playing)) return;
    this.stopTransport();
    this.beat = null;
    this.onChange();
  }

  /** Stopped, the next start counts bars from its own beginning. */
  private stopTransport() {
    this.transport.stop();
    this.origin = 0;
  }

  /** Starts the transport from bar 1, at `time` or soon. */
  private startTransport(time?: number) {
    void Tone.start();
    this.transport.position = 0;
    this.transport.start(time);
  }

  /**
   * Records after a whole bar counted down when count-in is on: from bar 2, or
   * while loops play, from the bar line after next. With it off, from bar 1 or
   * the next bar line.
   */
  record() {
    if (this.recording !== 'off') return;
    const { barTicks } = this.meter;
    this.takes = [];
    if (this.running) {
      // the next bar line may be a beat away; the one after leaves a whole bar to count
      this.recordFrom = nextBar(this.transport.ticks, barTicks) + (this.countIn ? barTicks : 0);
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
    const baked = to > this.recordFrom ? bake(this.takes, this.recordFrom, to, barTicks, this.grid, this.transport.PPQ) : null;
    this.endRecording();
    if (baked) {
      const at = this.recordFrom + baked.bars * barTicks;
      // a loop with none playing beside it is where bar 1 is
      if (!this.layers.some((layer) => layer.playing)) this.origin = at;
      this.startLayer(this.addLayer(baked), this.sourceAt(at));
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
  private addLayer({ bars, notes }: Baked, saved?: Pick<Layer, 'name' | 'muted' | 'solo'>): Layer {
    const id = ++this.lastId;
    const drums = notes.every((note) => note.drum);
    const layer: Layer = {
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
    };
    this.layers.push(layer);
    return layer;
  }

  /** Starts a layer from source bar `source`. */
  private startLayer(layer: Layer, source: number) {
    layer.playing = true;
    layer.from = source * this.meter.barTicks;
  }

  /** The source bar heard from transport tick `tick`, a bar line. */
  private sourceAt(tick: number) {
    return this.sourceBar(Math.max(0, Math.round((tick - this.origin) / this.meter.barTicks)));
  }

  /** New notes or length for a layer; heard from the next bar, without restarting it. */
  setLoop(id: number, { bars, notes }: Baked) {
    this.change(id, (layer) => {
      layer.bars = bars;
      layer.notes = notes;
    });
  }

  /** Sounds a note now, as the piano roll places it; heard even on a muted layer. */
  preview(note: LoopNote) {
    this.playNote(note, this.seconds(note.duration), Tone.immediate());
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

  private change(id: number, apply: (layer: Layer) => void) {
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
      cuts: this.cuts,
      layers: this.layers.map(({ name, bars, notes, muted, solo }) => ({ name, bars, notes, muted, solo })),
    };
  }

  /** Puts back what `snapshot` kept, every layer stopped. */
  restore({ bpm, signature, quantize, cuts, layers }: SavedLoops) {
    this.layers = [];
    this.cuts = cuts;
    this.cutHistory = [];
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
    this.stopTransport();
    for (const layer of this.layers) this.startLayer(layer, 0);
    this.startTransport();
    this.onChange();
  }

  /** Stops every layer, the metronome and any recording. */
  stopAll() {
    this.endRecording();
    this.stopTransport();
    for (const layer of this.layers) {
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
      layer.playing = false;
      layer.from = null;
    } else if (this.running) {
      this.startLayer(layer, this.sourceAt(nextBar(this.transport.ticks, this.meter.barTicks)));
    } else {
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
    this.layers = this.layers.filter((l) => l !== layer);
    this.onChange();
  }

  dispose() {
    this.endRecording();
    this.transport.stop();
    this.transport.cancel(0);
    this.click.dispose();
  }
}
